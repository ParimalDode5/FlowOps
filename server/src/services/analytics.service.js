import Request from '../models/Request.js';
import ApprovalTask from '../models/ApprovalTask.js';
import WorkflowExecution from '../models/WorkflowExecution.js';
import ActivityLog from '../models/ActivityLog.js';

export async function getAnalyticsOverview(organizationId) {
  const [
    totalRequests,
    pendingApprovalCount,
    completedWorkflows,
    rejectedRequests,
    byStatusAgg,
    byTypeAgg,
    avgApprovalAgg,
    trendAgg,
    recentActivity
  ] = await Promise.all([
    Request.countDocuments({ organizationId }),
    ApprovalTask.countDocuments({ organizationId, status: 'pending' }),
    WorkflowExecution.countDocuments({ organizationId, status: 'completed' }),
    Request.countDocuments({ organizationId, status: 'rejected' }),
    Request.aggregate([
      { $match: { organizationId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]),
    Request.aggregate([
      { $match: { organizationId } },
      { $group: { _id: '$requestType', count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]),
    WorkflowExecution.aggregate([
      {
        $match: {
          organizationId,
          status: 'completed',
          completedAt: { $ne: null },
          startedAt: { $ne: null }
        }
      },
      {
        $project: {
          durationMs: { $subtract: ['$completedAt', '$startedAt'] }
        }
      },
      {
        $group: {
          _id: null,
          avgDurationMs: { $avg: '$durationMs' },
          count: { $sum: 1 }
        }
      }
    ]),
    Request.aggregate([
      { $match: { organizationId } },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
          },
          total: { $sum: 1 },
          approved: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] }
          },
          rejected: {
            $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] }
          }
        }
      },
      { $sort: { _id: 1 } },
      { $limit: 14 }
    ]),
    ActivityLog.find({ organizationId })
      .populate('actorId', 'name email')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean()
  ]);

  const avgDurationMs = avgApprovalAgg[0]?.avgDurationMs ?? null;
  const avgApprovalHours =
    avgDurationMs !== null ? Number((avgDurationMs / (1000 * 60 * 60)).toFixed(2)) : null;

  return {
    summary: {
      totalRequests,
      pendingApprovalCount,
      completedWorkflows,
      rejectedRequests,
      avgApprovalHours,
      completedSampleSize: avgApprovalAgg[0]?.count || 0
    },
    requestsByStatus: byStatusAgg.map((item) => ({
      name: item._id,
      value: item.count
    })),
    requestsByType: byTypeAgg.map((item) => ({
      name: item._id,
      value: item.count
    })),
    dailyTrend: trendAgg.map((item) => ({
      date: item._id,
      total: item.total,
      approved: item.approved,
      rejected: item.rejected
    })),
    recentActivity
  };
}
