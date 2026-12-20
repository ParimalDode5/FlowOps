import { Router } from 'express';
import {
  getDashboard,
  getExpenses,
  reviewExpense,
  requestExpenseInfo,
  reimburseExpense
} from '../controllers/finance.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeCapabilities } from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import {
  financeReviewSchema,
  requestExpenseInfoSchema,
  updateReimbursementSchema
} from '../validators/finance.validator.js';

const router = Router();

router.use(authenticate, authorizeCapabilities('finance'));

router.get('/dashboard', getDashboard);
router.get('/expenses', getExpenses);
router.patch('/expenses/:id/review', validate(financeReviewSchema), reviewExpense);
router.post('/expenses/:id/request-info', validate(requestExpenseInfoSchema), requestExpenseInfo);
router.post('/expenses/:id/reimburse', validate(updateReimbursementSchema), reimburseExpense);

export default router;
