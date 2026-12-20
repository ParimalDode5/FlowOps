import WorkflowExecution from '../models/WorkflowExecution.js';
import ApprovalTask from '../models/ApprovalTask.js';
import ActivityLog from '../models/ActivityLog.js';
import ApiError from '../utils/ApiError.js';

export async function listExecutions({ organizationId, status, limit = 50 }) {
  const filter = { organizationId };
  if (status) {
    filter.status = status;
  }

  return WorkflowExecution.find(filter)
    .populate('workflowId', 'name workflowType version')
    .populate('requestId', 'title requestType status currentStage')
    .populate('requesterId', 'name email')
    .sort({ startedAt: -1 })
    .limit(Math.min(Number(limit) || 50, 100))
    .lean();
}

export async function getExecutionById({ organizationId, executionId }) {
  const execution = await WorkflowExecution.findOne({ _id: executionId, organizationId })
    .populate('workflowId', 'name workflowType version')
    .populate('requestId', 'title requestType status currentStage payload')
    .populate('requesterId', 'name email')
    .lean();

  if (!execution) {
    throw new ApiError(404, 'Workflow execution not found');
  }

  const [tasks, activityLogs] = await Promise.all([
    ApprovalTask.find({ organizationId, executionId: execution._id })
      .populate('assigneeId', 'name email')
      .populate('decidedBy', 'name email')
      .sort({ createdAt: 1 })
      .lean(),
    ActivityLog.find({ organizationId, executionId: execution._id })
      .populate('actorId', 'name email')
      .sort({ createdAt: 1 })
      .lean()
  ]);

  return { execution, tasks, activityLogs };
}
