import mongoose from 'mongoose';

export const WORKFLOW_TYPES = ['leave', 'expense', 'purchase'];
export const STEP_NODE_TYPES = ['trigger', 'condition', 'approval', 'action', 'completion'];
export const GRAPH_NODE_TYPES = ['trigger', 'condition', 'approval', 'action', 'end'];
export const LEAVE_APPROVAL_MODES = ['manager_only', 'manager_then_hr', 'hr_only', 'custom'];

const workflowStepSchema = new mongoose.Schema(
  {
    stepId: {
      type: String,
      required: true
    },
    name: {
      type: String,
      required: true
    },
    nodeType: {
      type: String,
      enum: STEP_NODE_TYPES,
      required: true
    },
    config: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  { _id: false }
);

const approverConfigSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['reporting_manager', 'role', 'capability', 'user'],
      required: true
    },
    value: { type: String, required: true, trim: true }
  },
  { _id: false }
);

const approvalStageSchema = new mongoose.Schema(
  {
    stageId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    order: { type: Number, required: true, min: 1 },
    approver: {
      type: approverConfigSchema,
      required: true
    },
    condition: {
      enabled: { type: Boolean, default: false },
      field: { type: String, default: '' },
      operator: { type: String, default: 'gt' },
      value: { type: mongoose.Schema.Types.Mixed, default: null }
    },
    deadlineHours: { type: Number, min: 0, max: 720, default: null },
    requireComment: { type: Boolean, default: false },
    required: { type: Boolean, default: true }
  },
  { _id: false }
);

const notificationSettingsSchema = new mongoose.Schema(
  {
    notifySubmitterOnSubmit: { type: Boolean, default: true },
    notifyApproversOnAssign: { type: Boolean, default: true },
    notifyRequesterOnDecision: { type: Boolean, default: true },
    notifyAdminsOnFailure: { type: Boolean, default: true }
  },
  { _id: false }
);

const workflowSnapshotVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    isActive: { type: Boolean, default: true },
    executionMode: { type: String, enum: ['linear', 'graph'], default: 'linear' },
    config: { type: mongoose.Schema.Types.Mixed, default: {} },
    approvalStages: { type: [approvalStageSchema], default: [] },
    graph: {
      nodes: { type: [mongoose.Schema.Types.Mixed], default: [] },
      edges: { type: [mongoose.Schema.Types.Mixed], default: [] }
    },
    notifications: { type: notificationSettingsSchema, default: () => ({}) },
    publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const workflowSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    workflowType: {
      type: String,
      enum: WORKFLOW_TYPES,
      required: true
    },
    isActive: {
      type: Boolean,
      default: true
    },
    version: {
      type: Number,
      default: 1,
      min: 1
    },
    config: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    approvalStages: {
      type: [approvalStageSchema],
      default: []
    },
    executionMode: {
      type: String,
      enum: ['linear', 'graph'],
      default: 'linear'
    },
    graph: {
      nodes: { type: [mongoose.Schema.Types.Mixed], default: [] },
      edges: { type: [mongoose.Schema.Types.Mixed], default: [] }
    },
    notifications: {
      type: notificationSettingsSchema,
      default: () => ({})
    },
    steps: {
      type: [workflowStepSchema],
      default: []
    },
    draft: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    versionHistory: {
      type: [workflowSnapshotVersionSchema],
      default: []
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    publishedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

workflowSchema.index({ organizationId: 1, workflowType: 1 }, { unique: true });
workflowSchema.index({ organizationId: 1, isActive: 1 });

export const Workflow = mongoose.model('Workflow', workflowSchema);
export default Workflow;
