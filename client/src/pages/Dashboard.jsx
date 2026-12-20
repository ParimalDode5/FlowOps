import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Clock,
  CheckCircle2,
  XCircle,
  GitBranch,
  CheckSquare,
  PlusCircle,
  ArrowRight,
  Wallet,
  ShoppingCart
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { getDashboardApi } from '../services/ops.service';
import { extractErrorMessage } from '../services/api';
import StatCard from '../components/ui/StatCard';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatDateTime, formatLabel } from '../utils/formatters';

export default function Dashboard() {
  const { user, role, capabilities = [] } = useAuth();
  const hasFinance = Array.isArray(capabilities) && capabilities.includes('finance');
  const hasProcurement = Array.isArray(capabilities) && capabilities.includes('procurement');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getDashboardApi();
      setData(res);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load dashboard'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 rounded bg-slate-200 animate-pulse" />
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (error) {
    return <ErrorBanner message={error} onRetry={loadDashboard} />;
  }

  const metrics = data?.metrics || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Welcome, {user?.name}</h1>
          <p className="text-sm text-slate-600">
            {formatLabel(role)} workspace overview powered by live request and workflow data.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {role === 'hr' && (
            <Link
              to="/hr/leaves"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <GitBranch className="h-4 w-4" />
              HR Leave Hub
            </Link>
          )}
          {hasFinance && (
            <Link
              to="/finance"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Wallet className="h-4 w-4" />
              Finance Workspace
            </Link>
          )}
          {hasProcurement && (
            <Link
              to="/procurement"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ShoppingCart className="h-4 w-4" />
              Procurement Hub
            </Link>
          )}
          {['owner', 'admin', 'hr', 'manager'].includes(role) && (
            <Link
              to="/approvals"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <CheckSquare className="h-4 w-4" />
              Approval Inbox
            </Link>
          )}
          <Link
            to="/requests/new"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <PlusCircle className="h-4 w-4" />
            New Request
          </Link>
        </div>
      </div>

      {(hasFinance || hasProcurement) && data?.operationalQueues && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {hasFinance && (
            <Link
              to="/finance"
              className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 flex items-center justify-between hover:bg-emerald-50/70 transition"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Finance Reimbursement Queue
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.operationalQueues.finance?.pendingFinanceQueue ?? 0} pending
                  <span className="ml-2 text-xs font-medium text-slate-600">
                    ({data.operationalQueues.finance?.assignedToMeFinance ?? 0} assigned to you)
                  </span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                Open <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          )}
          {hasProcurement && (
            <Link
              to="/procurement"
              className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 flex items-center justify-between hover:bg-indigo-50/70 transition"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                  Procurement Fulfillment Queue
                </p>
                <p className="mt-1 text-lg font-bold text-slate-900">
                  {data.operationalQueues.procurement?.pendingProcurementQueue ?? 0} active
                  <span className="ml-2 text-xs font-medium text-slate-600">
                    ({data.operationalQueues.procurement?.assignedToMeProcurement ?? 0} assigned to you)
                  </span>
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700">
                Open <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          )}
        </div>
      )}

      {/* Employee Dashboard */}
      {role === 'employee' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Submitted" value={metrics.totalRequests ?? 0} icon={FileText} tone="indigo" />
            <StatCard label="Pending" value={metrics.pendingRequests ?? 0} icon={Clock} tone="amber" />
            <StatCard label="Approved" value={metrics.approvedRequests ?? 0} icon={CheckCircle2} tone="emerald" />
            <StatCard label="Rejected" value={metrics.rejectedRequests ?? 0} icon={XCircle} tone="rose" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent Requests</h2>
                <Link to="/requests" className="text-xs font-medium text-indigo-600 hover:text-indigo-500 flex items-center gap-1">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {data.recentRequests?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.recentRequests.map((req) => (
                    <Link
                      key={req._id}
                      to={`/requests/${req._id}`}
                      className="flex items-center justify-between py-3 hover:bg-slate-50 px-2 rounded-lg -mx-2"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-medium text-slate-900">{req.title}</p>
                        <p className="text-xs text-slate-500">
                          {formatLabel(req.requestType)} · {formatDateTime(req.createdAt)}
                        </p>
                      </div>
                      <StatusBadge status={req.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No requests yet"
                  description="Submit your first leave or expense request to get started."
                />
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent Notifications</h2>
                <Link to="/notifications" className="text-xs font-medium text-indigo-600 hover:text-indigo-500 flex items-center gap-1">
                  Open inbox <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {data.recentNotifications?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.recentNotifications.map((n) => (
                    <div key={n._id} className="py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">{n.title}</p>
                        {!n.isRead && <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(n.createdAt)}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No notifications" description="Updates on your requests will appear here." />
              )}
            </section>
          </div>
        </>
      )}

      {/* HR Dashboard */}
      {role === 'hr' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Company Leaves" value={metrics.totalLeaveRequests ?? 0} icon={FileText} tone="indigo" />
            <StatCard label="Pending Leaves" value={metrics.pendingLeaveRequests ?? 0} icon={Clock} tone="amber" />
            <StatCard label="Approved Leaves" value={metrics.approvedLeaveRequests ?? 0} icon={CheckCircle2} tone="emerald" />
            <StatCard label="Rejected Leaves" value={metrics.rejectedLeaveRequests ?? 0} icon={XCircle} tone="rose" />
            <StatCard label="HR Reviews Pending" value={metrics.hrPendingApprovals ?? 0} icon={CheckSquare} tone="indigo" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Awaiting HR Review</h2>
                <Link to="/approvals" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                  Open inbox
                </Link>
              </div>
              {data.awaitingHrAction?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.awaitingHrAction.map((task) => (
                    <Link
                      key={task._id}
                      to={`/requests/${task.requestId?._id}`}
                      className="flex items-center justify-between py-3 hover:bg-slate-50 px-2 rounded-lg -mx-2"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {task.requestId?.title || 'Leave Request'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {task.requestId?.requesterId?.name} · {task.stepName}
                        </p>
                      </div>
                      <StatusBadge status={task.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState title="No pending HR reviews" description="Leave requests assigned for HR review will appear here." />
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent Company Leave Requests</h2>
                <Link to="/hr/leaves" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                  View all
                </Link>
              </div>
              {data.recentLeaveRequests?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.recentLeaveRequests.map((req) => (
                    <Link
                      key={req._id}
                      to={`/requests/${req._id}`}
                      className="flex items-center justify-between py-3 hover:bg-slate-50 px-2 rounded-lg -mx-2"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-medium text-slate-900">{req.title}</p>
                        <p className="text-xs text-slate-500">
                          {req.requesterId?.name} · {formatDateTime(req.createdAt)}
                        </p>
                      </div>
                      <StatusBadge status={req.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState title="No leave requests yet" description="Company leave activity will appear here." />
              )}
            </section>
          </div>
        </>
      )}

      {/* Manager Dashboard */}
      {role === 'manager' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard label="Pending Approval Tasks" value={metrics.pendingApprovals ?? 0} icon={Clock} tone="amber" />
            <StatCard label="Approved by Me" value={metrics.approvedRequests ?? 0} icon={CheckCircle2} tone="emerald" />
            <StatCard label="Rejected by Me" value={metrics.rejectedRequests ?? 0} icon={XCircle} tone="rose" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Requests Awaiting Action</h2>
                <Link to="/approvals" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                  Review all
                </Link>
              </div>
              {data.awaitingAction?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.awaitingAction.map((task) => (
                    <Link
                      key={task._id}
                      to={`/requests/${task.requestId?._id}`}
                      className="flex items-center justify-between py-3 hover:bg-slate-50 px-2 rounded-lg -mx-2"
                    >
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {task.requestId?.title || 'Request'}
                        </p>
                        <p className="text-xs text-slate-500">
                          From {task.requestId?.requesterId?.name} · {task.stepName}
                        </p>
                      </div>
                      <StatusBadge status={task.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState title="All caught up" description="No approval tasks are currently pending your review." />
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Approval Activity</h2>
              {data.recentApprovalActivity?.length ? (
                <div className="divide-y divide-slate-100">
                  {data.recentApprovalActivity.map((task) => (
                    <div key={task._id} className="flex items-center justify-between py-3">
                      <div className="min-w-0 pr-3">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {task.requestId?.title || 'Request'}
                        </p>
                        <p className="text-xs text-slate-500">
                          Decided {formatDateTime(task.decidedAt)}
                        </p>
                      </div>
                      <StatusBadge status={task.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No recent decisions" description="Your completed approvals and rejections will appear here." />
              )}
            </section>
          </div>
        </>
      )}

      {/* Owner / Admin Dashboard */}
      {['owner', 'admin'].includes(role) && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <StatCard label="Total Requests" value={metrics.totalRequests ?? 0} icon={FileText} tone="indigo" />
            <StatCard label="Pending" value={metrics.pendingRequests ?? 0} icon={Clock} tone="amber" />
            <StatCard label="Approved" value={metrics.approvedRequests ?? 0} icon={CheckCircle2} tone="emerald" />
            <StatCard label="Rejected" value={metrics.rejectedRequests ?? 0} icon={XCircle} tone="rose" />
            <StatCard label="Pending Tasks" value={metrics.pendingApprovals ?? 0} icon={CheckSquare} tone="amber" />
            <StatCard label="Active Workflows" value={metrics.activeWorkflows ?? 0} icon={GitBranch} tone="indigo" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900 mb-4">Requests by Type</h2>
              {data.charts?.byType?.length ? (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.charts.byType}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="type" tickFormatter={formatLabel} tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip formatter={(v) => [v, 'Requests']} labelFormatter={formatLabel} />
                      <Bar dataKey="count" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState title="No request data" description="Chart data appears once requests are submitted." />
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent Organization Activity</h2>
                <Link to="/executions" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                  Execution history
                </Link>
              </div>
              {data.recentActivity?.length ? (
                <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {data.recentActivity.map((item) => (
                    <div key={item._id} className="py-2.5">
                      <p className="text-sm text-slate-800">{item.description}</p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {item.actorId?.name || 'System'} · {formatDateTime(item.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState title="No activity logged" description="Organization workflow events will appear here." />
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
