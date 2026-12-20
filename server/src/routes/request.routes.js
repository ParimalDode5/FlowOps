import { Router } from 'express';
import {
  createRequest,
  getRequests,
  getMyRequests,
  getRequestById,
  downloadRequestAttachment,
  getRequestAttachmentUrl,
  respondToExpenseInfoRequest,
  downloadProcurementDocument,
  cancelMyRequest
} from '../controllers/request.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { requestAttachmentMiddleware } from '../middleware/upload.js';

const router = Router();

router.use(authenticate);

router.post('/', requestAttachmentMiddleware, createRequest);
router.get('/', getRequests);
router.get('/my', getMyRequests);
router.get('/:id/attachment/url', getRequestAttachmentUrl);
router.get('/:id/attachment', downloadRequestAttachment);
router.get('/:id/documents/:docKind/:docId?', downloadProcurementDocument);
router.get('/:id', getRequestById);
router.post('/:id/respond-info', requestAttachmentMiddleware, respondToExpenseInfoRequest);
router.patch('/:id/cancel', cancelMyRequest);

export default router;
