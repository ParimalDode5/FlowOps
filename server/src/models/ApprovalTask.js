import mongoose from 'mongoose';

export const TASK_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'];

const approvalTaskSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Request',
      required: true
    },
    executionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'WorkflowExecution',
      required: true
    },
    stepId: {
      type: String,
      required: true
    },
    stepName: {
      type: String,
      required: true
    },
    stage: {
      type: String,
      required: true,
      trim: true
    },
    assignmentType: {
      type: String,
      enum: ['reporting_manager', 'role', 'user'],
      default: 'role'
    },
    assigneeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    assigneeRole: {
      type: String,
      enum: ['manager', 'hr', 'admin', 'owner', 'employee'],
      required: true
    },
    status: {
      type: String,
      enum: TASK_STATUSES,
      default: 'pending'
    },
    dueAt: {
      type: Date,
      default: null
    },
    requireComment: {
      type: Boolean,
      default: false
    },
    decisionComment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: ''
    },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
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

approvalTaskSchema.index({ organizationId: 1, assigneeId: 1, status: 1, createdAt: -1 });
approvalTaskSchema.index({ organizationId: 1, requestId: 1 });
approvalTaskSchema.index({ executionId: 1, stepId: 1 });

export const ApprovalTask = mongoose.model('ApprovalTask', approvalTaskSchema);
export default ApprovalTask;
