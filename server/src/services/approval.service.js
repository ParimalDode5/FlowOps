import ApprovalTask from '../models/ApprovalTask.js';
import Request from '../models/Request.js';
import ApiError from '../utils/ApiError.js';
import { resumeExecution } from '../engine/workflowEngine.js';

export function canAccessTask(task, userId, membershipRole) {
  if (String(task.assigneeId?._id || task.assigneeId) === String(userId)) {
    return true;
  }

  // Specific-user and reporting-manager assignments can ONLY be decided by the assigned user
  if (task.assignmentType === 'user' || task.assignmentType === 'reporting_manager') {
    return false;
  }

  // Role-based escalated expense/purchase tasks can be reviewed by Owner or Admin (except requester)
  if (task.stage === 'escalated_approval' && ['owner', 'admin'].includes(membershipRole)) {
    return true;
  }

  // Role-based HR tasks can be reviewed by active HR members
  if (
    (task.stage === 'hr_approval' || task.assigneeRole === 'hr') &&
    membershipRole === 'hr'
  ) {
    return true;
  }

  // Role-based Admin/Owner tasks
  if (task.assigneeRole === 'admin' && ['admin', 'owner'].includes(membershipRole)) {
    return true;
  }
  if (task.assigneeRole === 'owner' && membershipRole === 'owner') {
    return true;
  }

  return false;
}

export async function listMyApprovalTasks({
  organizationId,
  userId,
  membershipRole,
  status,
  fromDate,
  toDate
}) {
  const filter = { organizationId };

  if (membershipRole === 'owner') {
    filter.$or = [
      { assigneeId: userId },
      { stage: 'escalated_approval', assignmentType: { $ne: 'user' } },
      { assigneeRole: { $in: ['owner', 'admin'] }, assignmentType: 'role' }
    ];
  } else if (membershipRole === 'admin') {
    filter.$or = [
      { assigneeId: userId },
      { stage: 'escalated_approval', assignmentType: { $ne: 'user' } },
      { assigneeRole: 'admin', assignmentType: 'role' }
    ];
  } else if (membershipRole === 'hr') {
    filter.$or = [
      { assigneeId: userId },
      { stage: 'hr_approval', assignmentType: { $ne: 'user' } },
      { assigneeRole: 'hr', assignmentType: 'role' }
    ];
  } else {
    filter.assigneeId = userId;
  }

  if (status) {
    filter.status = status;
  }

  if (fromDate || toDate) {
    filter.createdAt = {};
    if (fromDate) {
      const start = new Date(fromDate);
      if (!Number.isNaN(start.getTime())) filter.createdAt.$gte = start;
    }
    if (toDate) {
      const end = new Date(toDate);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        filter.createdAt.$lte = end;
      }
    }
    if (Object.keys(filter.createdAt).length === 0) {
      delete filter.createdAt;
    }
  }

  const tasks = await ApprovalTask.find(filter)
    .populate({
      path: 'requestId',
      populate: { path: 'requesterId', select: 'name email jobTitle' }
    })
    .populate('assigneeId', 'name email')
    .populate('decidedBy', 'name email')
    .sort({ status: 1, createdAt: -1 })
    .lean();

  // Hide tasks where the logged-in user is the requester (prevent self-approval UI confusion)
  return tasks.filter(
    (t) => String(t.requestId?.requesterId?._id || t.requestId?.requesterId) !== String(userId)
  );
}

export async function getApprovalTaskById({ organizationId, taskId, userId, membershipRole }) {
  const task = await ApprovalTask.findOne({ _id: taskId, organizationId })
    .populate({
      path: 'requestId',
      populate: { path: 'requesterId', select: 'name email jobTitle' }
    })
    .populate('assigneeId', 'name email')
    .populate('decidedBy', 'name email')
    .lean();

  if (!task) {
    throw new ApiError(404, 'Approval task not found');
  }

  if (!canAccessTask(task, userId, membershipRole) && !['owner', 'admin'].includes(membershipRole)) {
    throw new ApiError(403, 'You are not authorized to view this approval task');
  }

  return task;
}

export async function processApprovalDecision({
  organizationId,
  taskId,
  actor,
  membership,
  decision,
  comment = ''
}) {
  if (!['approved', 'rejected'].includes(decision)) {
    throw new ApiError(400, 'Decision must be either "approved" or "rejected"');
  }

  const existingTask = await ApprovalTask.findOne({ _id: taskId, organizationId }).lean();
  if (!existingTask) {
    throw new ApiError(404, 'Approval task not found');
  }

  const request = await Request.findOne({ _id: existingTask.requestId, organizationId }).lean();
  if (!request) {
    throw new ApiError(404, 'Associated request not found');
  }

  // Strictly block self-approval
  if (String(request.requesterId) === String(actor._id)) {
    throw new ApiError(403, 'You cannot approve or reject your own request');
  }

  // Enforce assignee / role authorization
  if (!canAccessTask(existingTask, actor._id, membership.role)) {
    throw new ApiError(403, 'You are not authorized to decide on an unassigned approval task');
  }

  const trimmedComment = String(comment || '').trim();
  if (decision === 'approved' && existingTask.requireComment && !trimmedComment) {
    throw new ApiError(400, 'An approval comment is required for this stage');
  }
  if (decision === 'rejected' && trimmedComment.length < 3) {
    throw new ApiError(400, 'Please provide a reason for rejecting this request');
  }

  // Atomic conditional update guarantees the same pending task cannot be processed twice
  const updatedTask = await ApprovalTask.findOneAndUpdate(
    {
      _id: taskId,
      organizationId,
      status: 'pending'
    },
    {
      $set: {
        status: decision,
        decisionComment: trimmedComment,
        decidedBy: actor._id,
        decidedAt: new Date()
      }
    },
    { new: true }
  );

  if (!updatedTask) {
    throw new ApiError(409, 'This approval task has already been processed');
  }

  const execution = await resumeExecution({
    organizationId,
    executionId: updatedTask.executionId,
    task: updatedTask,
    decision,
    actor,
    comment
  });

  const populatedTask = await ApprovalTask.findById(updatedTask._id)
    .populate({
      path: 'requestId',
      populate: { path: 'requesterId', select: 'name email' }
    })
    .populate('assigneeId', 'name email')
    .populate('decidedBy', 'name email')
    .lean();

  return { task: populatedTask, execution };
}
