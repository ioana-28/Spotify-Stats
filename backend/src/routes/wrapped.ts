import { Router } from 'express';
import {
    getWrapped,
    getWrappedInsight,
    refreshWrapped,
} from '../controllers/wrappedController.js';

const router = Router();

router.get('/', getWrapped);
router.post('/refresh', refreshWrapped);
router.get('/insight', getWrappedInsight);

export default router;
