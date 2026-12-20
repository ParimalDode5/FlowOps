import { Router } from 'express';
import { getOverview } from '../controllers/analytics.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';

const router = Router();

router.use(authenticate);
router.use(authorize('owner', 'admin'));

router.get('/overview', getOverview);

export default router;
