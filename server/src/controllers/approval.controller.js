import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listMyApprovalTasks,
  getApprovalTaskById,
  processApprovalDecision
} from '../services/approval.service.js';

export const getMyApprovalTasks = asyncHandler(async (req, res) => {
  const tasks = await listMyApprovalTasks({
    organizationId: req.organization._id,
    userId: req.user._id,
    membershipRole: req.membership.role,
    status: req.query.status,
    fromDate: req.query.fromDate,
    toDate: req.query.toDate
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Approval tasks retrieved',
    data: { tasks }
  });
});

export const getApprovalTask = asyncHandler(async (req, res) => {
  const task = await getApprovalTaskById({
    organizationId: req.organization._id,
    taskId: req.params.id,
    userId: req.user._id,
    membershipRole: req.membership.role
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Approval task retrieved',
    data: { task }
  });
});

export const approveTask = asyncHandler(async (req, res) => {
  const result = await processApprovalDecision({
    organizationId: req.organization._id,
    taskId: req.params.id,
    actor: req.user,
    membership: req.membership,
    decision: 'approved',
    comment: req.body.comment || ''
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Request approved successfully',
    data: result
  });
});

export const rejectTask = asyncHandler(async (req, res) => {
  const result = await processApprovalDecision({
    organizationId: req.organization._id,
    taskId: req.params.id,
    actor: req.user,
    membership: req.membership,
    decision: 'rejected',
    comment: req.body.comment || ''
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Request rejected successfully',
    data: result
  });
});
