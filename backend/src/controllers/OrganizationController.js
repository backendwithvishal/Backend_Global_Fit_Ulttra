export class OrganizationController {
    constructor({ organizationService }) {
        this.organizationService = organizationService;
    }

    // Helper: map error to HTTP status
    _status(error) {
        if (error.status) return error.status;
        const msg = (error.message || '').toLowerCase();
        if (msg.includes('not found')) return 404;
        if (msg.includes('unauthorized') || msg.includes('only owner') || msg.includes('does not match logged-in user') || msg.includes('please log in with')) return 403;
        if (msg.includes('expired')) return 410;
        return 400;
    }

    async createOrg(req, res, next) {
        try {
            const { name } = req.body;
            const ownerId = req.user.userId;

            if (!name) {
                return res.status(400).json({ error: 'Organization name is required', requestId: req.requestId });
            }

            const org = await this.organizationService.createOrganization(ownerId, name);
            res.status(201).json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                org
            });
        } catch (error) {
            next(error);
        }
    }

    async getOrg(req, res, next) {
        try {
            const org = await this.organizationService.getOrganization(req.params.id);
            if (!org) {
                return res.status(404).json({ error: 'Organization not found', requestId: req.requestId });
            }

            const callerId = req.user.userId.toString();
            const isMember = org.members && org.members.some(m => {
                const memberId = (m.userId?._id || m.userId)?.toString();
                return memberId === callerId;
            });
            const isAdmin = req.user.role?.toLowerCase() === 'admin';

            if (!isMember && !isAdmin) {
                return res.status(403).json({
                    error: 'Forbidden: You do not have access to this organization',
                    requestId: req.requestId
                });
            }

            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                org
            });
        } catch (error) {
            next(error);
        }
    }

    async getUserOrgs(req, res, next) {
        try {
            const userId = req.user.userId;
            const orgs = await this.organizationService.getUserOrganizations(userId);
            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                orgs
            });
        } catch (error) {
            next(error);
        }
    }

    async inviteMember(req, res, _next) {
        try {
            const orgId = req.params.orgId || req.body?.orgId || req.body?.organizationId;
            const { email, role } = req.body;
            const invitedById = req.user.userId;

            if (!orgId) {
                return res.status(400).json({ error: 'Organization ID is required in URL path or request body', requestId: req.requestId });
            }

            if (!email) {
                return res.status(400).json({ error: 'Invite email is required', requestId: req.requestId });
            }

            const invite = await this.organizationService.inviteMember(orgId, invitedById, email, role);
            res.status(201).json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                message: 'Invitation sent successfully.',
                invite,
            });
        } catch (error) {
            res.status(this._status(error)).json({ error: error.message, requestId: req.requestId });
        }
    }

    async acceptInvite(req, res, _next) {
        try {
            // Accept token from body OR query string (?token=...) OR params
            const token = req.body?.token || req.query?.token || req.params?.token;
            const userId = req.user.userId;

            if (!token) {
                return res.status(400).json({
                    error: 'Invitation token is required. Send it in the request body as { "token": "..." } or URL query ?token=...',
                    requestId: req.requestId
                });
            }

            const org = await this.organizationService.acceptInvitation(token, userId);
            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                message: 'Joined organization successfully.',
                org
            });
        } catch (error) {
            res.status(this._status(error)).json({ error: error.message, requestId: req.requestId });
        }
    }

    async removeMember(req, res, _next) {
        try {
            const { orgId, userId, memberId } = req.params;
            const actorId = req.user.userId;
            const targetId = userId || memberId || req.body?.userId || req.body?.memberId || req.body?.email;

            if (!targetId) {
                return res.status(400).json({ error: 'User ID, Member ID, or Email is required', requestId: req.requestId });
            }

            const org = await this.organizationService.removeMember(orgId, targetId, actorId);
            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                message: 'Member removed successfully.',
                org
            });
        } catch (error) {
            res.status(this._status(error)).json({ error: error.message, requestId: req.requestId });
        }
    }

    async updateMemberRole(req, res, _next) {
        try {
            const { orgId } = req.params;
            const targetMemberId = req.params.memberId || req.params.userId;
            const { role } = req.body;
            const actorId = req.user.userId;
            const actorRole = req.user.role;

            if (!role) {
                return res.status(400).json({ error: 'Role is required', requestId: req.requestId });
            }

            const org = await this.organizationService.updateMemberRole(orgId, targetMemberId, role, actorId, actorRole);
            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                message: 'Member role updated successfully.',
                org
            });
        } catch (error) {
            res.status(this._status(error)).json({ error: error.message, requestId: req.requestId });
        }
    }

    async getPendingInvites(req, res, _next) {
        try {
            const { orgId } = req.params;
            const actorId = req.user.userId;
            const invites = await this.organizationService.getPendingInvites(orgId, actorId);
            res.json({
                requestId: req.requestId,
                timestamp: new Date().toISOString(),
                invites
            });
        } catch (error) {
            res.status(this._status(error)).json({ error: error.message, requestId: req.requestId });
        }
    }
}

export default OrganizationController;
