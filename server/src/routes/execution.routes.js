import { Router } from 'express';
import { getExecutions, getExecutionDetails } from '../controllers/execution.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';

const router = Router();

router.use(authenticate);
router.use(authorize('owner', 'admin'));

router.get('/', getExecutions);
router.get('/:id', getExecutionDetails);

export default router;
