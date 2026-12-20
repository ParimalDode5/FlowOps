import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Paperclip, Eye, Users, BarChart3, Sliders } from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  getHrLeaveRequestsApi,
  getEmployeeLeaveHistoryApi,
  getLeavePolicyApi,
  getHrLeaveAnalyticsApi
} from '../services/hr.service';
import { listMembersApi } from '../services/organization.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatCard from '../components/ui/StatCard';
import StatusBadge from '../components/ui/StatusBadge';
import WorkflowConfigWorkbench from '../components/workflows/WorkflowConfigWorkbench';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatDate, formatDateTime, formatLabel } from '../utils/formatters';

const DEFAULT_LEAVE_KEYS = ['annual', 'sick', 'casual', 'parental', 'unpaid', 'emergency'];
const PIE_COLORS = ['#4f46e5', '#10b981', '#f59e0b', '#ef4444', '#64748b'];

export default function HrLeaveManagement() {
  const { organization } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState('requests'); // 'requests' | 'history' | 'policy' | 'analytics'

  const [members, setMembers] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [filters, setFilters] = useState({
    employeeId: '',
    leaveType: '',
    status: '',
    fromDate: '',
    toDate: '',
    search: ''
  });
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [requestsError, setRequestsError] = useState('');

  // Employee Leave History state
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [historyData, setHistoryData] = useState(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Leave Policy state
  const [leaveWorkflow, setLeaveWorkflow] = useState(null);
  const [loadingPolicy, setLoadingPolicy] = useState(false);

  // HR Analytics state
  const [analytics, setAnalytics] = useState(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  const loadLeavePolicy = useCallback(async () => {
    setLoadingPolicy(true);
    try {
      const wf = await getLeavePolicyApi();
      setLeaveWorkflow(wf);
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to load leave policy'), 'error');
    } finally {
      setLoadingPolicy(false);
    }
  }, [showToast]);

  useEffect(() => {
    listMembersApi()
      .then((list) => {
        setMembers(list);
        if (list.length > 0) {
          const defaultEmp = list.find((m) => m.role === 'employee') || list[0];
          setSelectedEmployeeId(defaultEmp.userId);
        }
      })
      .catch(() => {});
    getLeavePolicyApi().then(setLeaveWorkflow).catch(() => {});
  }, []);

  const loadLeaveRequests = useCallback(async () => {
    setLoadingRequests(true);
    setRequestsError('');
    try {
      const params = {};
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params[k] = v;
      });
      const list = await getHrLeaveRequestsApi(params);
      setLeaveRequests(list);
    } catch (err) {
      setRequestsError(extractErrorMessage(err, 'Failed to load company leave requests'));
    } finally {
      setLoadingRequests(false);
    }
  }, [filters]);

  useEffect(() => {
    if (activeTab === 'requests') {
      loadLeaveRequests();
    }
  }, [activeTab, loadLeaveRequests]);

  useEffect(() => {
    if (activeTab === 'history' && selectedEmployeeId) {
      setLoadingHistory(true);
      getEmployeeLeaveHistoryApi(selectedEmployeeId)
        .then(setHistoryData)
        .catch((err) => showToast(extractErrorMessage(err, 'Failed to load employee history'), 'error'))
        .finally(() => setLoadingHistory(false));
    }
  }, [activeTab, selectedEmployeeId, showToast]);

  useEffect(() => {
    if (activeTab === 'policy' && !leaveWorkflow) {
      loadLeavePolicy();
    }
  }, [activeTab, leaveWorkflow, loadLeavePolicy]);

  useEffect(() => {
    if (activeTab === 'analytics') {
      setLoadingAnalytics(true);
      getHrLeaveAnalyticsApi()
        .then(setAnalytics)
        .catch((err) => showToast(extractErrorMessage(err, 'Failed to load HR leave analytics'), 'error'))
        .finally(() => setLoadingAnalytics(false));
    }
  }, [activeTab, showToast]);

  const leaveFilterOptions = leaveWorkflow?.config?.leaveTypes?.length
    ? leaveWorkflow.config.leaveTypes.map((lt) => ({
        key: lt.key,
        label: lt.name || lt.label || formatLabel(lt.key)
      }))
    : DEFAULT_LEAVE_KEYS.map((key) => ({ key, label: formatLabel(key) }));

  const tabs = [
    { id: 'requests', label: 'Company Leaves', icon: Calendar },
    { id: 'history', label: 'Employee History', icon: Users },
    { id: 'policy', label: 'Leave Policies', icon: Sliders },
    { id: 'analytics', label: 'HR Analytics', icon: BarChart3 }
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">HR Leave Management</h1>
        <p className="text-sm text-slate-600">
          Review organization-wide leave requests, supporting documents, employee leave history, and approval policies.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Company Leave Requests */}
      {activeTab === 'requests' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <input
              type="text"
              placeholder="Search reason or title..."
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm lg:col-span-2"
            />
            <select
              value={filters.employeeId}
              onChange={(e) => setFilters({ ...filters, employeeId: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">All Employees</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </select>
            <select
              value={filters.leaveType}
              onChange={(e) => setFilters({ ...filters, leaveType: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">All Leave Types</option>
              {leaveFilterOptions.map((lt) => (
                <option key={lt.key} value={lt.key}>
                  {lt.label}
                </option>
              ))}
            </select>
            <select
              value={filters.status}
              onChange={(e) => setFilters({ ...filters, status: e.target.value })}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="in_review">In Review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <div className="flex gap-2">
              <input
                type="date"
                aria-label="From date"
                value={filters.fromDate}
                onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="date"
                aria-label="To date"
                value={filters.toDate}
                onChange={(e) => setFilters({ ...filters, toDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
          </div>

          {loadingRequests ? (
            <LoadingSkeleton rows={4} />
          ) : requestsError ? (
            <ErrorBanner message={requestsError} onRetry={loadLeaveRequests} />
          ) : leaveRequests.length === 0 ? (
            <EmptyState
              title="No leave requests match filters"
              description="Adjust your filters or check back when employees submit leave requests."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                        Employee
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                        Leave Type & Dates
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                        Document
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-semibold uppercase text-slate-500">
                        Status
                      </th>
                      <th className="px-4 py-3 text-right text-xs font-semibold uppercase text-slate-500">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leaveRequests.map((req) => (
                      <tr key={req._id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{req.requesterId?.name}</p>
                          <p className="text-xs text-slate-500">{req.requesterId?.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">
                            {formatLabel(req.payload?.leaveType)} · {req.payload?.totalDays || 1} day(s)
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatDate(req.payload?.startDate)} to {formatDate(req.payload?.endDate)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {req.attachment?.originalName ? (
                            <span className="inline-flex items-center gap-1 text-indigo-700 font-medium">
                              <Paperclip className="h-3.5 w-3.5" /> {req.attachment.originalName}
                            </span>
                          ) : (
                            <span className="text-slate-400">None</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge status={req.status} />
                            {req.pendingHrTaskId && (
                              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                                HR Action Needed
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to={`/requests/${req._id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" /> Review
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Employee Leave History */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-wrap items-center gap-3">
            <label htmlFor="hr-history-emp" className="text-sm font-medium text-slate-700">
              Select Employee:
            </label>
            <select
              id="hr-history-emp"
              value={selectedEmployeeId}
              onChange={(e) => setSelectedEmployeeId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm min-w-[240px]"
            >
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name} ({formatLabel(m.role)} · {m.department})
                </option>
              ))}
            </select>
          </div>

          {loadingHistory ? (
            <LoadingSkeleton rows={4} />
          ) : historyData ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <StatCard label="Total Leaves" value={historyData.summary.totalRequests} />
                <StatCard label="Approved" value={historyData.summary.approved} tone="emerald" />
                <StatCard label="Pending" value={historyData.summary.pending} tone="amber" />
                <StatCard label="Rejected" value={historyData.summary.rejected} tone="rose" />
                <StatCard label="Approved Days" value={historyData.summary.approvedDays} tone="indigo" />
              </div>

              {historyData.requests.length === 0 ? (
                <EmptyState
                  title="No leave history"
                  description={`${historyData.employee.name} has not submitted any leave requests yet.`}
                />
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 shadow-sm">
                  {historyData.requests.map((req) => (
                    <div key={req._id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{req.title}</p>
                        <p className="text-xs text-slate-600">{req.payload?.reason}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Submitted {formatDateTime(req.createdAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusBadge status={req.status} />
                        <Link
                          to={`/requests/${req._id}`}
                          className="text-xs font-medium text-indigo-600 hover:underline"
                        >
                          Details
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Tab 3: Leave Policies & Approval Mode */}
      {activeTab === 'policy' && (
        loadingPolicy ? (
          <LoadingSkeleton rows={5} />
        ) : leaveWorkflow ? (
          <WorkflowConfigWorkbench
            workflow={leaveWorkflow}
            members={members}
            currency={organization?.currency || 'INR'}
            onUpdated={(updated) => setLeaveWorkflow(updated)}
          />
        ) : (
          <ErrorBanner message="Unable to load Leave policy workflow" onRetry={loadLeavePolicy} />
        )
      )}

      {/* Tab 4: HR Leave Analytics */}
      {activeTab === 'analytics' && (
        loadingAnalytics ? (
          <LoadingSkeleton rows={5} />
        ) : analytics ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <StatCard label="Total Leaves" value={analytics.summary.totalLeaves} tone="indigo" />
              <StatCard label="Pending Leaves" value={analytics.summary.pendingLeaves} tone="amber" />
              <StatCard label="Approved Leaves" value={analytics.summary.approvedLeaves} tone="emerald" />
              <StatCard label="Rejected Leaves" value={analytics.summary.rejectedLeaves} tone="rose" />
              <StatCard label="HR Reviews Pending" value={analytics.summary.pendingHrReviews} tone="indigo" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-semibold text-slate-900 mb-4">Leaves by Type</h2>
                {analytics.byLeaveType?.length ? (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.byLeaveType}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={80}
                          label={({ name, value }) => `${formatLabel(name)} (${value})`}
                        >
                          {analytics.byLeaveType.map((entry, idx) => (
                            <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v, name) => [v, formatLabel(name)]} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState title="No leave data" description="Statistics appear as leave requests are submitted." />
                )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="text-sm font-semibold text-slate-900 mb-4">Leaves by Status</h2>
                {analytics.byStatus?.length ? (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.byStatus}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="name" tickFormatter={formatLabel} tick={{ fontSize: 12 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip formatter={(v) => [v, 'Leaves']} labelFormatter={formatLabel} />
                        <Bar dataKey="value" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState title="No leave status data" description="Submit leave requests to view distribution." />
                )}
              </section>
            </div>
          </div>
        ) : null
      )}
    </div>
  );
}
