import { Router } from 'express';
import {
  getWorkflows,
  getWorkflowDetails,
  updateWorkflow,
  saveDraft,
  discardDraft,
  publishWorkflow,
  previewWorkflow,
  toggleWorkflowStatus,
  migrateWorkflows
} from '../controllers/workflow.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import authorize from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import { updateWorkflowSchema, updateWorkflowStatusSchema } from '../validators/workflow.validator.js';

const router = Router();

router.use(authenticate);

router.get('/', getWorkflows);
router.post('/migrate', authorize('owner', 'admin'), migrateWorkflows);
router.get('/:id', getWorkflowDetails);
router.patch(
  '/:id',
  authorize('owner', 'admin', 'hr'),
  validate(updateWorkflowSchema),
  updateWorkflow
);
router.patch(
  '/:id/draft',
  authorize('owner', 'admin', 'hr'),
  validate(updateWorkflowSchema),
  saveDraft
);
router.post(
  '/:id/publish',
  authorize('owner', 'admin', 'hr'),
  validate(updateWorkflowSchema),
  publishWorkflow
);
router.post('/:id/discard-draft', authorize('owner', 'admin', 'hr'), discardDraft);
router.post(
  '/:id/preview',
  authorize('owner', 'admin', 'hr'),
  validate(updateWorkflowSchema),
  previewWorkflow
);
router.patch(
  '/:id/status',
  authorize('owner', 'admin', 'hr'),
  validate(updateWorkflowStatusSchema),
  toggleWorkflowStatus
);

export default router;
