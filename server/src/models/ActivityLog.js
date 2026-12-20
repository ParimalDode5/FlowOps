import mongoose from 'mongoose';

export const ACTIVITY_EVENT_TYPES = [
  'request_submitted',
  'request_cancelled',
  'approval_task_assigned',
  'request_approved',
  'request_rejected',
  'additional_approval_required',
  'workflow_started',
  'workflow_completed',
  'workflow_failed',
  'workflow_updated',
  'configuration_created',
  'draft_saved',
  'workflow_published',
  'workflow_deactivated',
  'approval_stages_changed',
  'policy_rules_updated',
  'member_added',
  'member_updated',
  'finance_review_updated',
  'reimbursement_updated',
  'expense_info_requested',
  'expense_info_submitted',
  'quotation_added',
  'supplier_selected',
  'purchase_order_created',
  'delivery_recorded',
  'purchase_closed'
];

const activityLogSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Request',
      default: null
    },
    executionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkflowExecution',
      default: null
    },
    eventType: {
      type: String,
      enum: ACTIVITY_EVENT_TYPES,
      required: true
    },
    description: {
      type: String,
      required: true,
      maxlength: 500
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

activityLogSchema.index({ organizationId: 1, createdAt: -1 });
activityLogSchema.index({ organizationId: 1, requestId: 1, createdAt: 1 });
activityLogSchema.index({ organizationId: 1, executionId: 1, createdAt: 1 });

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
export default ActivityLog;
