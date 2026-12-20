import mongoose from 'mongoose';

export const REQUEST_TYPES = ['leave', 'expense', 'purchase'];
export const REQUEST_STATUSES = ['pending', 'in_review', 'approved', 'rejected', 'cancelled', 'failed'];

export const EXPENSE_APPROVAL_STATUSES = [
  'submitted',
  'under_review',
  'waiting_for_approval',
  'needs_information',
  'approved',
  'rejected'
];
export const REIMBURSEMENT_STATUSES = [
  'not_eligible',
  'pending_payment',
  'processing',
  'paid',
  'payment_failed',
  'on_hold'
];

export const PURCHASE_APPROVAL_STATUSES = [
  'draft',
  'submitted',
  'pending_approval',
  'approved_for_purchase',
  'rejected',
  'cancelled'
];
export const PROCUREMENT_STATUSES = [
  'not_started',
  'pending_review',
  'ordered',
  'partially_received',
  'received',
  'closed',
  'cancelled'
];

export const DOCUMENT_CATEGORIES = [
  'medical_leave',
  'expense_receipt',
  'purchase_quotation',
  'purchase_order',
  'delivery_evidence',
  'general'
];

export const attachmentMetadataSchema = new mongoose.Schema(
  {
    storageProvider: { type: String, enum: ['local', 's3'], default: 'local' },
    bucket: { type: String, default: null },
    objectKey: { type: String, default: null },
    originalFilename: { type: String, default: null },
    originalName: { type: String, default: null },
    storedName: { type: String, default: null },
    contentType: { type: String, default: null },
    mimeType: { type: String, default: null },
    fileSize: { type: Number, default: 0 },
    size: { type: Number, default: 0 },
    checksum: { type: String, default: null },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
    requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'Request', default: null },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    documentCategory: { type: String, enum: DOCUMENT_CATEGORIES, default: 'general' },
    createdAt: { type: Date, default: Date.now },
    url: { type: String, default: null }
  },
  { _id: false }
);

const expenseReimbursementHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    note: { type: String, default: '' },
    transactionReference: { type: String, default: null },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const expenseLifecycleSchema = new mongoose.Schema(
  {
    approvalStatus: {
      type: String,
      enum: EXPENSE_APPROVAL_STATUSES,
      default: 'submitted'
    },
    reimbursementStatus: {
      type: String,
      enum: REIMBURSEMENT_STATUSES,
      default: 'not_eligible'
    },
    financeQueueStatus: {
      type: String,
      enum: ['none', 'queued', 'in_review', 'completed'],
      default: 'none'
    },
    policyCompliant: { type: Boolean, default: null },
    financeNotes: { type: String, default: '', maxlength: 1000 },
    requestedInfoMessage: { type: String, default: '', maxlength: 1000 },
    requestedInfoBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    requestedInfoAt: { type: Date, default: null },
    infoSubmittedAt: { type: Date, default: null },
    infoResponseNote: { type: String, default: '', maxlength: 1000 },
    transactionReference: { type: String, default: null, maxlength: 140 },
    paymentDate: { type: Date, default: null },
    processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    processedAt: { type: Date, default: null },
    assignedFinanceMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    assignedFinanceUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reimbursementHistory: { type: [expenseReimbursementHistorySchema], default: [] }
  },
  { _id: false }
);

const supplierQuotationSchema = new mongoose.Schema(
  {
    quotationId: { type: String, required: true },
    supplierName: { type: String, required: true, trim: true, maxlength: 140 },
    quotedAmount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR', maxlength: 6 },
    deliveryEstimate: { type: String, default: '', maxlength: 140 },
    validityDate: { type: Date, default: null },
    comments: { type: String, default: '', maxlength: 600 },
    attachment: { type: attachmentMetadataSchema, default: null },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const deliveryRecordSchema = new mongoose.Schema(
  {
    receivedQuantity: { type: Number, required: true, min: 1 },
    note: { type: String, default: '', maxlength: 600 },
    attachment: { type: attachmentMetadataSchema, default: null },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    recordedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const purchaseLifecycleSchema = new mongoose.Schema(
  {
    approvalStatus: {
      type: String,
      enum: PURCHASE_APPROVAL_STATUSES,
      default: 'submitted'
    },
    procurementStatus: {
      type: String,
      enum: PROCUREMENT_STATUSES,
      default: 'not_started'
    },
    quotations: { type: [supplierQuotationSchema], default: [] },
    selectedQuotationId: { type: String, default: null },
    selectedSupplier: { type: String, default: null, maxlength: 140 },
    selectionReason: { type: String, default: '', maxlength: 1000 },
    poNumber: { type: String, default: null, maxlength: 100 },
    orderDate: { type: Date, default: null },
    expectedDeliveryDate: { type: Date, default: null },
    poDocument: { type: attachmentMetadataSchema, default: null },
    orderedQuantity: { type: Number, default: 0 },
    deliveredQuantity: { type: Number, default: 0 },
    deliveries: { type: [deliveryRecordSchema], default: [] },
    procurementNotes: { type: String, default: '', maxlength: 1000 },
    closedAt: { type: Date, default: null },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    assignedProcurementMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Membership',
      default: null
    },
    assignedProcurementUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  },
  { _id: false }
);

const requestSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workflow',
      required: true
    },
    executionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkflowExecution',
      default: null
    },
    requestType: {
      type: String,
      enum: REQUEST_TYPES,
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160
    },
    status: {
      type: String,
      enum: REQUEST_STATUSES,
      default: 'pending'
    },
    currentStage: {
      type: String,
      default: 'submitted'
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },
    attachment: {
      type: attachmentMetadataSchema,
      default: null
    },
    expenseLifecycle: {
      type: expenseLifecycleSchema,
      default: undefined
    },
    purchaseLifecycle: {
      type: purchaseLifecycleSchema,
      default: undefined
    },
    idempotencyKey: {
      type: String,
      default: null
    },
    decidedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

requestSchema.index({ organizationId: 1, createdAt: -1 });
requestSchema.index({ organizationId: 1, requesterId: 1, createdAt: -1 });
requestSchema.index({ organizationId: 1, status: 1 });
requestSchema.index({ organizationId: 1, requestType: 1 });
requestSchema.index({ organizationId: 1, requestType: 1, 'expenseLifecycle.reimbursementStatus': 1 });
requestSchema.index({ organizationId: 1, requestType: 1, 'purchaseLifecycle.procurementStatus': 1 });
requestSchema.index(
  { organizationId: 1, requesterId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export const Request = mongoose.model('Request', requestSchema);
export default Request;
