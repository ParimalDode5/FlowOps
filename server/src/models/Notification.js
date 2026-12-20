import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = [
  'request_submitted',
  'approval_task_assigned',
  'request_approved',
  'request_rejected',
  'additional_approval_required',
  'workflow_completed',
  'workflow_failed',
  'finance_queue_assigned',
  'reimbursement_updated',
  'reimbursement_paid',
  'expense_info_requested',
  'expense_info_submitted',
  'procurement_queue_assigned',
  'purchase_order_updated',
  'delivery_recorded',
  'purchase_closed'
];

const notificationSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true
    },
    title: {
      type: String,
      required: true,
      maxlength: 160
    },
    message: {
      type: String,
      required: true,
      maxlength: 500
    },
    relatedRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Request',
      default: null
    },
    relatedTaskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ApprovalTask',
      default: null
    },
    isRead: {
      type: Boolean,
      default: false
    },
    readAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

notificationSchema.index({ organizationId: 1, recipientId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
