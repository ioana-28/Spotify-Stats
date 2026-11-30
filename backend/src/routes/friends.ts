import { Router } from 'express';
import {
    acceptInvite,
    createInvite,
    declineInvite,
    getComparison,
    getProfile,
    listFriends,
    listInvites,
    previewInvite,
    refreshProfile,
    removeFriend,
} from '../controllers/friendController.js';

const router = Router();

router.get('/profile', getProfile);
router.post('/profile/refresh', refreshProfile);
router.post('/invites', createInvite);
router.get('/invites', listInvites);
router.get('/invites/:token', previewInvite);
router.post('/invites/:token/accept', acceptInvite);
router.post('/invites/:token/decline', declineInvite);
router.get('/', listFriends);
router.get('/:friendshipId/comparison', getComparison);
router.delete('/:friendshipId', removeFriend);

export default router;
