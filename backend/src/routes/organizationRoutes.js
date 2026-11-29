import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';

export const createOrganizationRoutes = (controller) => {
    const router = Router();

    // All routes in this router require authentication
    router.use(requireAuth);

    // Organization CRUD
    router.post('/', (req, res, next) => controller.createOrg(req, res, next));
    router.get('/', (req, res, next) => controller.getUserOrgs(req, res, next));

    // Invites - Acceptance (placed before /:id to prevent any route collision)
    const acceptRoutes = [
        '/invite/accept',
        '/invites/accept',
        '/invitations/accept',
        '/accept-invite',
        '/:orgId/invite/accept',
        '/:orgId/invites/accept',
    ];
    acceptRoutes.forEach(path => {
        router.post(path, (req, res, next) => controller.acceptInvite(req, res, next));
    });

    // Invites - Creation & Listing
    router.post('/invite', (req, res, next) => controller.inviteMember(req, res, next));
    router.post('/:orgId/invite', (req, res, next) => controller.inviteMember(req, res, next));
    router.post('/:orgId/invites', (req, res, next) => controller.inviteMember(req, res, next));
    router.get('/:orgId/invites', (req, res, next) => controller.getPendingInvites(req, res, next));

    // Organization Details by ID
    router.get('/:id', (req, res, next) => controller.getOrg(req, res, next));

    // Members
    router.delete('/:orgId/members', (req, res, next) => controller.removeMember(req, res, next));
    router.delete('/:orgId/members/:userId', (req, res, next) => controller.removeMember(req, res, next));
    router.delete('/:orgId/members/:memberId', (req, res, next) => controller.removeMember(req, res, next));
    router.route('/:orgId/members/:memberId/role')
        .patch((req, res, next) => controller.updateMemberRole(req, res, next))
        .put((req, res, next) => controller.updateMemberRole(req, res, next));
    router.route('/:orgId/members/:userId/role')
        .patch((req, res, next) => controller.updateMemberRole(req, res, next))
        .put((req, res, next) => controller.updateMemberRole(req, res, next));

    return router;
};

export default createOrganizationRoutes;
