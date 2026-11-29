import crypto from 'crypto';
import { logger } from '../config/logger.js';

export class OrganizationService {
    constructor({ organizationRepository, invitationRepository, userRepository, emailService = null }) {
        this.organizationRepository = organizationRepository;
        this.invitationRepository = invitationRepository;
        this.userRepository = userRepository;
        this.emailService = emailService;
    }

    async createOrganization(ownerId, name) {
        try {
            // Generate clean slug from name
            let slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            if (!slug) slug = 'workspace';

            // Check slug uniqueness
            let checkSlug = slug;
            let counter = 1;
            while (await this.organizationRepository.findBySlug(checkSlug)) {
                checkSlug = `${slug}-${counter}`;
                counter++;
            }

            const org = await this.organizationRepository.create({
                name,
                slug: checkSlug,
                ownerId,
                members: [{
                    userId: ownerId,
                    role: 'Owner',
                    joinedAt: new Date()
                }]
            });

            return org;
        } catch (error) {
            logger.error('Error in createOrganization', { ownerId, name, error: error.message });
            throw error;
        }
    }

    async getOrganization(orgId) {
        return this.organizationRepository.findById(orgId);
    }

    async getUserOrganizations(userId) {
        return this.organizationRepository.findByUserId(userId);
    }

    async inviteMember(orgId, invitedById, email, role = 'Member') {
        try {
            const org = await this.organizationRepository.findById(orgId);
            if (!org) {
                const err = new Error('Organization not found');
                err.status = 404;
                throw err;
            }

            // Check if the caller is Owner or Admin
            const isOwner = org.ownerId && org.ownerId.toString() === invitedById.toString();
            const actorMember = org.members.find(m => {
                const uId = (m.userId?._id || m.userId)?.toString();
                return uId === invitedById.toString();
            });

            if (!isOwner && (!actorMember || !['Owner', 'Admin'].includes(actorMember.role))) {
                const err = new Error('Unauthorized. Only Owners and Admins can invite members.');
                err.status = 403;
                throw err;
            }

            const normalizedEmail = String(email).trim().toLowerCase();

            // Check if user is already a member of this organization
            const isAlreadyMember = org.members.some(m => {
                const mEmail = (m.userId?.email || '').trim().toLowerCase();
                return mEmail === normalizedEmail;
            });
            if (isAlreadyMember) {
                throw new Error('User is already a member of this organization');
            }

            // Check if active pending invitation exists
            const existingInvite = await this.invitationRepository.findByEmailAndOrg(normalizedEmail, orgId);
            if (existingInvite) {
                // Renew existing pending invite so the user is never stuck
                const newToken = crypto.randomBytes(32).toString('hex');
                const newExpiresAt = new Date();
                newExpiresAt.setDate(newExpiresAt.getDate() + 7);

                existingInvite.token = newToken;
                existingInvite.expiresAt = newExpiresAt;
                if (role) existingInvite.role = role;
                if (typeof existingInvite.save === 'function') {
                    await existingInvite.save();
                }

                // Resend email
                if (this.emailService) {
                    await this.emailService.sendInvitationEmail(normalizedEmail, org.name, newToken).catch(err => {
                        logger.warn('Failed to resend invitation email', { error: err.message, token: newToken });
                    });
                }

                const renewedObj = typeof existingInvite.toObject === 'function' ? existingInvite.toObject() : { ...existingInvite };
                renewedObj.token = newToken;
                return renewedObj;
            }

            const token = crypto.randomBytes(32).toString('hex');
            const expiresAt = new Date();
            expiresAt.setDate(expiresAt.getDate() + 7); // 7-day expiry

            const invite = await this.invitationRepository.create({
                organizationId: orgId,
                email: normalizedEmail,
                role,
                token,
                invitedById,
                expiresAt,
            });

            // Try to send the invitation email; fall back to logging the token so testing is still possible
            if (this.emailService) {
                await this.emailService.sendInvitationEmail(normalizedEmail, org.name, token).catch(err => {
                    logger.warn('Failed to send invitation email — token logged below for manual use', {
                        error: err.message,
                        orgName: org.name,
                        email: normalizedEmail,
                        token,
                    });
                });
            } else {
                logger.info('[INVITATION LINK — no email service]', { orgName: org.name, email: normalizedEmail, token });
            }

            // Always return the token in the API response so the caller can share it manually
            const inviteObj = typeof invite.toObject === 'function' ? invite.toObject() : { ...invite };
            inviteObj.token = token;
            return inviteObj;
        } catch (error) {
            logger.error('Error in inviteMember', { orgId, email, error: error.message });
            throw error;
        }
    }

    async acceptInvitation(token, userId) {
        try {
            if (!token) {
                throw new Error('Invitation token is required');
            }

            const cleanToken = decodeURIComponent(String(token)).trim();
            const invite = await this.invitationRepository.findByToken(cleanToken);
            if (!invite) {
                const err = new Error('Invitation not found or already used. Please check the token.');
                err.status = 404;
                throw err;
            }

            if (new Date() > invite.expiresAt) {
                await this.invitationRepository.updateStatus(invite._id, 'Expired');
                const err = new Error('Invitation has expired. Please ask for a new invitation.');
                err.status = 410;
                throw err;
            }

            const user = await this.userRepository.findById(userId);
            if (!user) {
                const err = new Error('User not found');
                err.status = 404;
                throw err;
            }

            const userEmail = String(user.email || '').trim().toLowerCase();
            const inviteEmail = String(invite.email || '').trim().toLowerCase();

            if (userEmail !== inviteEmail) {
                const err = new Error(
                    `This invitation was sent to ${inviteEmail}. You are currently logged in as ${userEmail}. ` +
                    'Please log in with that email address to accept it.'
                );
                err.status = 403;
                throw err;
            }

            const orgId = invite.organizationId?._id || invite.organizationId;

            // Check if already a member
            const existingOrg = await this.organizationRepository.findById(orgId);
            if (existingOrg) {
                const isAlready = existingOrg.members.some(m => {
                    const uId = (m.userId?._id || m.userId)?.toString();
                    return uId === userId.toString();
                });
                if (isAlready) {
                    await this.invitationRepository.updateStatus(invite._id, 'Accepted');
                    return existingOrg;
                }
            }

            // Add user to organization
            const org = await this.organizationRepository.addMember(
                orgId,
                userId,
                invite.role
            );

            // Update user's active organizationId if not set
            if (!user.organizationId) {
                user.organizationId = orgId;
                if (typeof user.save === 'function') {
                    await user.save();
                }
            }

            // Mark invitation as accepted
            await this.invitationRepository.updateStatus(invite._id, 'Accepted');

            logger.info('Invitation accepted', {
                orgId,
                userId,
                role: invite.role,
            });
            return org;
        } catch (error) {
            logger.error('Error in acceptInvitation', { userId, error: error.message });
            throw error;
        }
    }

    async removeMember(orgId, targetIdentifier, actorId) {
        try {
            const org = await this.organizationRepository.findById(orgId);
            if (!org) {
                const err = new Error('Organization not found');
                err.status = 404;
                throw err;
            }

            // Safe member lookup — handle both populated and un-populated userId
            const getMemberId = (m) => (m.userId?._id || m.userId)?.toString();

            const isOwner = org.ownerId && org.ownerId.toString() === actorId.toString();
            const actorMember = org.members.find(m => getMemberId(m) === actorId.toString());
            const isOrgAdmin = actorMember && ['Owner', 'Admin'].includes(actorMember.role);

            if (!isOwner && !isOrgAdmin) {
                const err = new Error('Unauthorized. Only Owners and Admins can remove members.');
                err.status = 403;
                throw err;
            }

            const cleanTarget = String(targetIdentifier || '').trim();
            const isEmail = cleanTarget.includes('@');

            // If target is an email, find corresponding user ID first
            let targetUserIdFromEmail = null;
            if (isEmail && this.userRepository) {
                const userByEmail = await this.userRepository.findByEmail(cleanTarget.toLowerCase());
                if (userByEmail) {
                    targetUserIdFromEmail = (userByEmail._id || userByEmail.id).toString();
                }
            }

            const targetMember = org.members.find(m => {
                const uId = getMemberId(m);
                const subId = m._id ? m._id.toString() : null;
                const mEmail = (m.userId?.email || '').trim().toLowerCase();

                if (isEmail) {
                    return (targetUserIdFromEmail && uId === targetUserIdFromEmail) ||
                           (mEmail && mEmail === cleanTarget.toLowerCase());
                }
                return uId === cleanTarget || subId === cleanTarget;
            });

            if (!targetMember) {
                const err = new Error(`User "${cleanTarget}" is not a member of this organization`);
                err.status = 404;
                throw err;
            }

            // Prevent removing the Owner
            if (targetMember.role === 'Owner') {
                const err = new Error('Cannot remove the organization owner');
                err.status = 403;
                throw err;
            }

            // Prevent Admins from removing other Admins or Owners
            if (!isOwner && actorMember?.role === 'Admin' && ['Owner', 'Admin'].includes(targetMember.role)) {
                const err = new Error('Admins cannot remove owners or other admins');
                err.status = 403;
                throw err;
            }

            const actualUserId = targetMember.userId?._id || targetMember.userId;
            const updatedOrg = await this.organizationRepository.removeMember(orgId, actualUserId);

            // Unlink organizationId on User document if it points to this org
            if (this.userRepository && actualUserId) {
                try {
                    const userDoc = await this.userRepository.findById(actualUserId);
                    if (userDoc && userDoc.organizationId && userDoc.organizationId.toString() === orgId.toString()) {
                        userDoc.organizationId = null;
                        if (typeof userDoc.save === 'function') {
                            await userDoc.save();
                        }
                    }
                } catch (userErr) {
                    logger.warn('Could not reset user organizationId on member removal', { error: userErr.message });
                }
            }

            return updatedOrg;
        } catch (error) {
            logger.error('Error in removeMember', { orgId, targetIdentifier, actorId, error: error.message });
            throw error;
        }
    }

    async updateMemberRole(orgId, memberOrUserId, newRole, actorId, actorRole = '') {
        try {
            const org = await this.organizationRepository.findById(orgId);
            if (!org) {
                const err = new Error('Organization not found');
                err.status = 404;
                throw err;
            }

            const getMemberId = (m) => (m.userId?._id || m.userId)?.toString();

            const isOwner = org.ownerId && org.ownerId.toString() === actorId.toString();
            const normalizedActorRole = String(actorRole || '').toLowerCase().replace(/[-_]/g, '');
            const isSystemAdmin = normalizedActorRole === 'admin' || normalizedActorRole === 'superadmin';

            const actorMember = org.members.find(m => getMemberId(m) === actorId.toString());
            const isOrgAdmin = actorMember && ['Owner', 'Admin'].includes(actorMember.role);

            if (!isOwner && !isOrgAdmin && !isSystemAdmin) {
                const err = new Error('Unauthorized. Only Owners and Admins can change member roles.');
                err.status = 403;
                throw err;
            }

            const targetMember = org.members.find(m => {
                const uId = getMemberId(m);
                const subId = m._id ? m._id.toString() : null;
                return uId === memberOrUserId.toString() || (subId && subId === memberOrUserId.toString());
            });

            if (!targetMember) {
                const err = new Error('User is not a member of this organization');
                err.status = 404;
                throw err;
            }

            if (targetMember.role === 'Owner') {
                const err = new Error('Cannot change the role of the organization owner');
                err.status = 403;
                throw err;
            }

            if (!isOwner && !isSystemAdmin && actorMember?.role === 'Admin' && ['Owner', 'Admin'].includes(targetMember.role)) {
                const err = new Error('Admins cannot change roles of owners or other admins');
                err.status = 403;
                throw err;
            }

            const actualUserId = targetMember.userId?._id || targetMember.userId;
            return await this.organizationRepository.updateMemberRole(org._id, actualUserId, newRole);
        } catch (error) {
            logger.error('Error in updateMemberRole', { orgId, memberOrUserId, newRole, actorId, error: error.message });
            throw error;
        }
    }

    async getPendingInvites(orgId, actorId) {
        try {
            const org = await this.organizationRepository.findById(orgId);
            if (!org) {
                const err = new Error('Organization not found');
                err.status = 404;
                throw err;
            }

            // Safe lookup — handle un-populated userId
            const getMemberId = (m) => (m.userId?._id || m.userId)?.toString();

            const isOwner = org.ownerId && org.ownerId.toString() === actorId.toString();
            const actorMember = org.members.find(m => getMemberId(m) === actorId.toString());
            const hasAccess = isOwner || (actorMember && ['Owner', 'Admin', 'Manager'].includes(actorMember.role));

            if (!hasAccess) {
                const err = new Error('Unauthorized. Only Owners, Admins, and Managers can view pending invites.');
                err.status = 403;
                throw err;
            }

            return await this.invitationRepository.findPendingByOrgId(orgId);
        } catch (error) {
            logger.error('Error in getPendingInvites', { orgId, actorId, error: error.message });
            throw error;
        }
    }
}

export default OrganizationService;
