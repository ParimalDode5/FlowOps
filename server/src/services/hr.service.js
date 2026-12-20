import mongoose from 'mongoose';
import Request from '../models/Request.js';
import Workflow from '../models/Workflow.js';
import ApprovalTask from '../models/ApprovalTask.js';
import Membership from '../models/Membership.js';
import ApiError from '../utils/ApiError.js';
import { hydrateWorkflowDefaults, LEAVE_WORKFLOW_STEPS } from '../engine/workflowDefinitions.js';
import { publishWorkflowConfig } from './workflow.service.js';

export async function listCompanyLeaveRequests({
  organizationId,
  employeeId,
  leaveType,
  status,
  fromDate,
  toDate,
  search
}) {
  const filter = {
    organizationId,
    requestType: 'leave'
  };

  if (employeeId) {
    if (!mongoose.Types.ObjectId.isValid(employeeId)) {
      throw new ApiError(400, 'Invalid employee identifier');
    }
    filter.requesterId = employeeId;
  }

  if (leaveType) {
    filter['payload.leaveType'] = leaveType;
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

  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { title: { $regex: escaped, $options: 'i' } },
      { 'payload.reason': { $regex: escaped, $options: 'i' } }
    ];
  }

  const [requests, pendingHrTasks] = await Promise.all([
    Request.find(filter)
      .populate('requesterId', 'name email jobTitle')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean(),
    ApprovalTask.find({
      organizationId,
      stage: 'hr_approval',
      status: 'pending'
    })
      .select('requestId _id')
      .lean()
  ]);

  const hrTaskByRequest = new Map(
    pendingHrTasks.map((t) => [String(t.requestId), String(t._id)])
  );

  return requests.map((req) => ({
    ...req,
    pendingHrTaskId: hrTaskByRequest.get(String(req._id)) || null
  }));
}

export async function getEmployeeLeaveHistory({ organizationId, employeeId }) {
  if (!mongoose.Types.ObjectId.isValid(employeeId)) {
    throw new ApiError(400, 'Invalid employee identifier');
  }

  const membership = await Membership.findOne({ organizationId, userId: employeeId })
    .populate('userId', 'name email jobTitle')
    .populate('managerId', 'name email')
    .lean();

  if (!membership) {
    throw new ApiError(404, 'Employee not found in this organization');
  }

  const requests = await Request.find({
    organizationId,
    requesterId: employeeId,
    requestType: 'leave'
  })
    .sort({ createdAt: -1 })
    .lean();

  const summary = {
    totalRequests: requests.length,
    approved: 0,
    rejected: 0,
    pending: 0,
    approvedDays: 0
  };

  for (const req of requests) {
    if (req.status === 'approved') {
      summary.approved += 1;
      summary.approvedDays += Number(req.payload?.totalDays || 1);
    } else if (req.status === 'rejected') {
      summary.rejected += 1;
    } else if (['pending', 'in_review'].includes(req.status)) {
      summary.pending += 1;
    }
  }

  return {
    employee: {
      userId: membership.userId?._id,
      name: membership.userId?.name,
      email: membership.userId?.email,
      jobTitle: membership.userId?.jobTitle || '',
      role: membership.role,
      department: membership.department,
      manager: membership.managerId
        ? { _id: membership.managerId._id, name: membership.managerId.name }
        : null
    },
    summary,
    requests
  };
}

export async function getLeavePolicy(organizationId) {
  const workflow = await Workflow.findOne({ organizationId, workflowType: 'leave' }).lean();
  if (!workflow) {
    throw new ApiError(404, 'Leave workflow template not found');
  }
  return hydrateWorkflowDefaults(workflow);
}

export async function updateLeavePolicy({ organizationId, actorId, actorRole = 'hr', updates }) {
  const workflow = await Workflow.findOne({ organizationId, workflowType: 'leave' }).lean();
  if (!workflow) {
    throw new ApiError(404, 'Leave workflow template not found');
  }

  const hydrated = hydrateWorkflowDefaults(workflow);
  const nextConfig = {
    ...hydrated.config
  };

  if (updates.approvalMode !== undefined) nextConfig.approvalMode = updates.approvalMode;
  if (updates.leaveTypes !== undefined) nextConfig.leaveTypes = updates.leaveTypes;
  if (updates.allowedLeaveTypes !== undefined) {
    nextConfig.allowedLeaveTypes = updates.allowedLeaveTypes;
    nextConfig.leaveTypes = hydrated.config.leaveTypes.map((lt) => ({
      ...lt,
      enabled: updates.allowedLeaveTypes.includes(lt.key)
    }));
  }
  if (updates.minimumNoticeDays !== undefined) nextConfig.minimumNoticeDays = updates.minimumNoticeDays;
  if (updates.allowPastDates !== undefined) nextConfig.allowPastDates = updates.allowPastDates;
  if (updates.maxLeaveDays !== undefined) nextConfig.maxLeaveDays = updates.maxLeaveDays;
  if (updates.documentRequirementMode !== undefined) {
    nextConfig.documentRequirementMode = updates.documentRequirementMode;
  }
  if (updates.maxAttachmentSizeMb !== undefined) {
    nextConfig.maxAttachmentSizeMb = updates.maxAttachmentSizeMb;
  }

  return publishWorkflowConfig({
    organizationId,
    workflowId: workflow._id,
    actorId,
    actorRole,
    updates: {
      isActive: updates.isActive,
      config: nextConfig,
      approvalStages: updates.approvalStages,
      notifications: updates.notifications
    }
  });
}

export async function getHrLeaveAnalytics(organizationId) {
  const [totalLeaves, pendingHrTasks, byStatusAgg, byTypeAgg, approvedDaysAgg] = await Promise.all([
    Request.countDocuments({ organizationId, requestType: 'leave' }),
    ApprovalTask.countDocuments({ organizationId, stage: 'hr_approval', status: 'pending' }),
    Request.aggregate([
      { $match: { organizationId, requestType: 'leave' } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]),
    Request.aggregate([
      { $match: { organizationId, requestType: 'leave' } },
      { $group: { _id: '$payload.leaveType', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]),
    Request.aggregate([
      { $match: { organizationId, requestType: 'leave', status: 'approved' } },
      {
        $group: {
          _id: null,
          totalApprovedDays: { $sum: { $ifNull: ['$payload.totalDays', 1] } },
          approvedCount: { $sum: 1 }
        }
      }
    ])
  ]);

  const statusMap = Object.fromEntries(byStatusAgg.map((r) => [r._id, r.count]));

  return {
    summary: {
      totalLeaves,
      pendingLeaves: (statusMap.pending || 0) + (statusMap.in_review || 0),
      approvedLeaves: statusMap.approved || 0,
      rejectedLeaves: statusMap.rejected || 0,
      pendingHrReviews: pendingHrTasks,
      totalApprovedDays: approvedDaysAgg[0]?.totalApprovedDays || 0
    },
    byLeaveType: byTypeAgg.map((item) => ({
      name: item._id || 'unknown',
      value: item.count
    })),
    byStatus: byStatusAgg.map((item) => ({
      name: item._id,
      value: item.count
    }))
  };
}
