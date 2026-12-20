import { Router } from 'express';
import {
  getDashboard,
  getPurchases,
  postQuotation,
  postSelectSupplier,
  postPurchaseOrder,
  postDelivery,
  postClosePurchase
} from '../controllers/procurement.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeCapabilities } from '../middleware/authorize.js';
import validate from '../middleware/validate.js';
import { singleAttachmentMiddleware } from '../middleware/upload.js';
import {
  addQuotationSchema,
  selectSupplierSchema,
  createPurchaseOrderSchema,
  recordDeliverySchema,
  closePurchaseSchema
} from '../validators/procurement.validator.js';

const router = Router();

router.use(authenticate, authorizeCapabilities('procurement'));

router.get('/dashboard', getDashboard);
router.get('/purchases', getPurchases);
router.post(
  '/purchases/:id/quotations',
  singleAttachmentMiddleware,
  validate(addQuotationSchema),
  postQuotation
);
router.post(
  '/purchases/:id/select-supplier',
  validate(selectSupplierSchema),
  postSelectSupplier
);
router.post(
  '/purchases/:id/purchase-order',
  singleAttachmentMiddleware,
  validate(createPurchaseOrderSchema),
  postPurchaseOrder
);
router.post(
  '/purchases/:id/deliveries',
  singleAttachmentMiddleware,
  validate(recordDeliverySchema),
  postDelivery
);
router.post(
  '/purchases/:id/close',
  validate(closePurchaseSchema),
  postClosePurchase
);

export default router;
