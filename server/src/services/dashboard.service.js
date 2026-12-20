import Request from '../models/Request.js';
import ApprovalTask from '../models/ApprovalTask.js';
import Workflow from '../models/Workflow.js';
import Notification from '../models/Notification.js';
import ActivityLog from '../models/ActivityLog.js';

async function getCapabilityQueues({ organizationId, userId, capabilities = [] }) {
  const caps = Array.isArray(capabilities) ? capabilities : [];
  const result = {};

  if (caps.includes('finance')) {
    const [pendingFinanceQueue, assignedToMeFinance] = await Promise.all([
      Request.countDocuments({
        organizationId,
        requestType: 'expense',
        status: 'approved',
        'expenseLifecycle.reimbursementStatus': { $in: ['pending_payment', 'processing', 'on_hold'] }
      }),
      Request.countDocuments({
        organizationId,
        requestType: 'expense',
        status: 'approved',
        'expenseLifecycle.assignedFinanceUserId': userId,
        'expenseLifecycle.reimbursementStatus': { $in: ['pending_payment', 'processing', 'on_hold'] }
      })
    ]);
    result.finance = { pendingFinanceQueue, assignedToMeFinance };
  }

  if (caps.includes('procurement')) {
    const [pendingProcurementQueue, assignedToMeProcurement] = await Promise.all([
      Request.countDocuments({
        organizationId,
        requestType: 'purchase',
        status: 'approved',
        'purchaseLifecycle.procurementStatus': {
          $in: ['pending_review', 'ordered', 'partially_received']
        }
      }),
      Request.countDocuments({
        organizationId,
        requestType: 'purchase',
        status: 'approved',
        'purchaseLifecycle.assignedProcurementUserId': userId,
        'purchaseLifecycle.procurementStatus': {
          $in: ['pending_review', 'ordered', 'partially_received']
        }
      })
    ]);
    result.procurement = { pendingProcurementQueue, assignedToMeProcurement };
  }

  return result;
}

export async function getDashboardSummary({ organizationId, userId, role, capabilities = [] }) {
  const operationalQueues = await getCapabilityQueues({ organizationId, userId, capabilities });
  if (role === 'employee') {
    const [total, pending, approved, rejected, recentRequests, recentNotifications] = await Promise.all([
      Request.countDocuments({ organizationId, requesterId: userId }),
      Request.countDocuments({ organizationId, requesterId: userId, status: { $in: ['pending', 'in_review'] } }),
      Request.countDocuments({ organizationId, requesterId: userId, status: 'approved' }),
      Request.countDocuments({ organizationId, requesterId: userId, status: 'rejected' }),
      Request.find({ organizationId, requesterId: userId })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      Notification.find({ organizationId, recipientId: userId })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean()
    ]);

    return {
      role,
      capabilities,
      operationalQueues,
      metrics: {
        totalRequests: total,
        pendingRequests: pending,
        approvedRequests: approved,
        rejectedRequests: rejected
      },
      recentRequests,
      recentNotifications
    };
  }

  if (role === 'hr') {
    const [
      totalLeave,
      pendingLeave,
      approvedLeave,
      rejectedLeave,
      hrPendingTasks,
      recentLeaveRequests,
      awaitingHrAction
    ] = await Promise.all([
      Request.countDocuments({ organizationId, requestType: 'leave' }),
      Request.countDocuments({
        organizationId,
        requestType: 'leave',
        status: { $in: ['pending', 'in_review'] }
      }),
      Request.countDocuments({ organizationId, requestType: 'leave', status: 'approved' }),
      Request.countDocuments({ organizationId, requestType: 'leave', status: 'rejected' }),
      ApprovalTask.countDocuments({
        organizationId,
        stage: 'hr_approval',
        status: 'pending'
      }),
      Request.find({ organizationId, requestType: 'leave' })
        .populate('requesterId', 'name email')
        .sort({ createdAt: -1 })
        .limit(6)
        .lean(),
      ApprovalTask.find({
        organizationId,
        stage: 'hr_approval',
        status: 'pending'
      })
        .populate({
          path: 'requestId',
          populate: { path: 'requesterId', select: 'name email' }
        })
        .sort({ createdAt: -1 })
        .limit(6)
        .lean()
    ]);

    return {
      role,
      capabilities,
      operationalQueues,
      metrics: {
        totalLeaveRequests: totalLeave,
        pendingLeaveRequests: pendingLeave,
        approvedLeaveRequests: approvedLeave,
        rejectedLeaveRequests: rejectedLeave,
        hrPendingApprovals: hrPendingTasks
      },
      recentLeaveRequests,
      awaitingHrAction: awaitingHrAction.filter(
        (t) => String(t.requestId?.requesterId?._id || t.requestId?.requesterId) !== String(userId)
      )
    };
  }

  if (role === 'manager') {
    const [pendingTasksCount, approvedByMe, rejectedByMe, awaitingAction, recentApprovalActivity] =
      await Promise.all([
        ApprovalTask.countDocuments({ organizationId, assigneeId: userId, status: 'pending' }),
        ApprovalTask.countDocuments({ organizationId, decidedBy: userId, status: 'approved' }),
        ApprovalTask.countDocuments({ organizationId, decidedBy: userId, status: 'rejected' }),
        ApprovalTask.find({ organizationId, assigneeId: userId, status: 'pending' })
          .populate({
            path: 'requestId',
            populate: { path: 'requesterId', select: 'name email' }
          })
          .sort({ createdAt: -1 })
          .limit(6)
          .lean(),
        ApprovalTask.find({ organizationId, decidedBy: userId, status: { $in: ['approved', 'rejected'] } })
          .populate({
            path: 'requestId',
            populate: { path: 'requesterId', select: 'name email' }
          })
          .sort({ decidedAt: -1 })
          .limit(6)
          .lean()
      ]);

    return {
      role,
      capabilities,
      operationalQueues,
      metrics: {
        pendingApprovals: pendingTasksCount,
        approvedRequests: approvedByMe,
        rejectedRequests: rejectedByMe
      },
      awaitingAction,
      recentApprovalActivity
    };
  }

  // Owner or Admin dashboard
  const [
    totalRequests,
    pendingRequests,
    approvedRequests,
    rejectedRequests,
    pendingTasks,
    activeWorkflows,
    recentActivity,
    requestsByTypeAgg,
    requestsByStatusAgg
  ] = await Promise.all([
    Request.countDocuments({ organizationId }),
    Request.countDocuments({ organizationId, status: { $in: ['pending', 'in_review'] } }),
    Request.countDocuments({ organizationId, status: 'approved' }),
    Request.countDocuments({ organizationId, status: 'rejected' }),
    ApprovalTask.countDocuments({ organizationId, status: 'pending' }),
    Workflow.countDocuments({ organizationId, isActive: true }),
    ActivityLog.find({ organizationId })
      .populate('actorId', 'name email')
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
    Request.aggregate([
      { $match: { organizationId } },
      { $group: { _id: '$requestType', count: { $sum: 1 } } }
    ]),
    Request.aggregate([
      { $match: { organizationId } },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ])
  ]);

  const byType = requestsByTypeAgg.map((r) => ({ type: r._id, count: r.count }));
  const byStatus = requestsByStatusAgg.map((r) => ({ status: r._id, count: r.count }));

  return {
    role,
    capabilities,
    operationalQueues,
    metrics: {
      totalRequests,
      pendingRequests,
      approvedRequests,
      rejectedRequests,
      pendingApprovals: pendingTasks,
      activeWorkflows
    },
    charts: {
      byType,
      byStatus
    },
    recentActivity
  };
}
