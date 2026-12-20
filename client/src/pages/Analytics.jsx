import { useEffect, useState, useCallback } from 'react';
import {
  FileText,
  Clock,
  CheckCircle2,
  XCircle,
  Timer
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend
} from 'recharts';
import { getAnalyticsOverviewApi } from '../services/ops.service';
import { extractErrorMessage } from '../services/api';
import StatCard from '../components/ui/StatCard';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatDateTime, formatLabel } from '../utils/formatters';

const PIE_COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#64748b'];

export default function Analytics() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await getAnalyticsOverviewApi();
      setData(res);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load analytics'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorBanner message={error} onRetry={loadAnalytics} />;
  if (!data) return null;

  const { summary, requestsByStatus, requestsByType, dailyTrend, recentActivity } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Organization Analytics</h1>
        <p className="text-sm text-slate-600">
          Real-time aggregations across submitted requests, approval turnaround, and workflow outcomes.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label="Total Requests" value={summary.totalRequests} icon={FileText} tone="indigo" />
        <StatCard label="Pending Approvals" value={summary.pendingApprovalCount} icon={Clock} tone="amber" />
        <StatCard label="Completed Workflows" value={summary.completedWorkflows} icon={CheckCircle2} tone="emerald" />
        <StatCard label="Rejected Requests" value={summary.rejectedRequests} icon={XCircle} tone="rose" />
        <StatCard
          label="Avg Approval Time"
          value={
            summary.avgApprovalHours !== null
              ? `${summary.avgApprovalHours} hrs`
              : 'Insufficient data'
          }
          hint={
            summary.completedSampleSize > 0
              ? `Across ${summary.completedSampleSize} completed workflow(s)`
              : 'Needs completed workflows'
          }
          icon={Timer}
          tone="slate"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Requests by Status</h2>
          {requestsByStatus.length ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={requestsByStatus}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={85}
                    label={({ name, value }) => `${formatLabel(name)} (${value})`}
                  >
                    {requestsByStatus.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v, name) => [v, formatLabel(name)]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="No status data" description="Submit requests to populate status distribution." />
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Requests by Type</h2>
          {requestsByType.length ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={requestsByType}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tickFormatter={formatLabel} tick={{ fontSize: 12 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v) => [v, 'Requests']} labelFormatter={formatLabel} />
                  <Bar dataKey="value" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="No request types" description="Breakdown by leave, expense, and purchase appears here." />
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Daily Request Volume</h2>
          {dailyTrend.length ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="total" name="Submitted" stroke="#4f46e5" strokeWidth={2} />
                  <Line type="monotone" dataKey="approved" name="Approved" stroke="#10b981" strokeWidth={2} />
                  <Line type="monotone" dataKey="rejected" name="Rejected" stroke="#ef4444" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="No trend data yet" description="Daily submission trends appear once requests exist." />
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Recent Request Activity</h2>
          {recentActivity.length ? (
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {recentActivity.map((item) => (
                <div key={item._id} className="py-2.5">
                  <p className="text-sm text-slate-800">{item.description}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {item.actorId?.name || 'System'} · {formatDateTime(item.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No recent activity" description="Recent workflow events will appear here." />
          )}
        </section>
      </div>
    </div>
  );
}
