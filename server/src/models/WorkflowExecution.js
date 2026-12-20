import mongoose from 'mongoose';

export const EXECUTION_STATUSES = [
  'running',
  'waiting_for_approval',
  'completed',
  'rejected',
  'failed'
];

const workflowExecutionSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true
    },
    workflowId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workflow',
      required: true
    },
    workflowSnapshot: {
      name: { type: String, required: true },
      workflowType: { type: String, required: true },
      version: { type: Number, required: true },
      executionMode: { type: String, enum: ['linear', 'graph'], default: 'linear' },
      config: { type: mongoose.Schema.Types.Mixed, required: true },
      approvalStages: { type: [mongoose.Schema.Types.Mixed], default: [] },
      graph: {
        nodes: { type: [mongoose.Schema.Types.Mixed], default: [] },
        edges: { type: [mongoose.Schema.Types.Mixed], default: [] }
      },
      notifications: { type: mongoose.Schema.Types.Mixed, default: {} },
      steps: { type: [mongoose.Schema.Types.Mixed], required: true }
    },
    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Request',
      required: true
    },
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    triggerData: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    currentStepIndex: {
      type: Number,
      default: 0
    },
    currentStepId: {
      type: String,
      default: ''
    },
    currentStepName: {
      type: String,
      default: ''
    },
    currentNodeId: {
      type: String,
      default: ''
    },
    completedNodes: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    selectedBranches: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    approvalDecisions: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    failedNodes: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    status: {
      type: String,
      enum: EXECUTION_STATUSES,
      default: 'running'
    },
    startedAt: {
      type: Date,
      default: Date.now
    },
    completedAt: {
      type: Date,
      default: null
    },
    error: {
      message: { type: String, default: null },
      code: { type: String, default: null },
      stepId: { type: String, default: null },
      occurredAt: { type: Date, default: null }
    }
  },
  {
    timestamps: true
  }
);

workflowExecutionSchema.index({ organizationId: 1, startedAt: -1 });
workflowExecutionSchema.index({ organizationId: 1, status: 1 });
workflowExecutionSchema.index({ requestId: 1 }, { unique: true });

export const WorkflowExecution = mongoose.model('WorkflowExecution', workflowExecutionSchema);
export default WorkflowExecution;
