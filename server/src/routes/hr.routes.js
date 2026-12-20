import { Router } from 'express';
import {
  getLeaveRequests,
  getEmployeeHistory,
  fetchLeavePolicy,
  saveLeavePolicy,
  getLeaveAnalytics
} from '../controllers/hr.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import { updateLeavePolicySchema } from '../validators/hr.validator.js';

const router = Router();

router.use(authenticate);
router.use(authorize('hr', 'owner', 'admin'));

router.get('/leave-requests', getLeaveRequests);
router.get('/employees/:userId/leave-history', getEmployeeHistory);
router.get('/leave-policy', fetchLeavePolicy);
router.patch('/leave-policy', validate(updateLeavePolicySchema), saveLeavePolicy);
router.get('/leave-analytics', getLeaveAnalytics);

export default router;
