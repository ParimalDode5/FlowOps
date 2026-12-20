import { Router } from 'express';
import {
  getMyApprovalTasks,
  getApprovalTask,
  approveTask,
  rejectTask
} from '../controllers/approval.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRolesOrCapabilities } from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import { approvalDecisionSchema, rejectDecisionSchema } from '../validators/approval.validator.js';

const router = Router();

router.use(authenticate);
router.use(
  authorizeRolesOrCapabilities({
    roles: ['owner', 'admin', 'hr', 'manager'],
    capabilities: ['finance', 'procurement']
  })
);

router.get('/my-tasks', getMyApprovalTasks);
router.get('/:id', getApprovalTask);
router.post('/:id/approve', validate(approvalDecisionSchema), approveTask);
router.post('/:id/reject', validate(rejectDecisionSchema), rejectTask);

export default router;
