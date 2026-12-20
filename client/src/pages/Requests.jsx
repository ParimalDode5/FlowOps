import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, Search, Eye } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getAllRequestsApi, getMyRequestsApi } from '../services/request.service';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatDateTime, formatLabel, formatCurrency } from '../utils/formatters';

export default function Requests() {
  const { role, capabilities, organization } = useAuth();
  const hasOperationalCapability =
    Array.isArray(capabilities) &&
    capabilities.some((cap) => cap === 'finance' || cap === 'procurement');
  const canViewAllScope = role !== 'employee' || hasOperationalCapability;
  const [requests, setRequests] = useState([]);
  const [scope, setScope] = useState(canViewAllScope ? 'all' : 'my');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (typeFilter) params.requestType = typeFilter;
      if (search.trim()) params.search = search.trim();

      const fetcher = scope === 'my' || !canViewAllScope ? getMyRequestsApi : getAllRequestsApi;
      const list = await fetcher(params);
      setRequests(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load requests'));
    } finally {
      setLoading(false);
    }
  }, [scope, canViewAllScope, statusFilter, typeFilter, search]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const currency = organization?.currency || 'INR';

  const getSummaryMetric = (req) => {
    if (req.requestType === 'expense') return formatCurrency(req.payload?.amount, currency);
    if (req.requestType === 'purchase') return formatCurrency(req.payload?.estimatedCost, currency);
    if (req.requestType === 'leave') {
      const days = req.payload?.totalDays;
      return days ? `${days} day${days > 1 ? 's' : ''}` : formatLabel(req.payload?.leaveType);
    }
    return '-';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {canViewAllScope ? 'Requests' : 'My Requests'}
          </h1>
          <p className="text-sm text-slate-600">Track submitted requests, current stages, and decisions.</p>
        </div>
        <Link
          to="/requests/new"
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <PlusCircle className="h-4 w-4" />
          Submit Request
        </Link>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-wrap items-center gap-3">
        {canViewAllScope && (
          <div className="flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                scope === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {role === 'manager'
                ? 'Team & Mine'
                : role === 'hr'
                ? 'Company Leaves & Mine'
                : role === 'employee'
                ? 'Company Requests'
                : 'All Company'}
            </button>
            <button
              type="button"
              onClick={() => setScope('my')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                scope === 'my' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              My Submissions
            </button>
          </div>
        )}

        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All Types</option>
          <option value="leave">Leave</option>
          <option value="expense">Expense</option>
          <option value="purchase">Purchase</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All Statuses</option>
          <option value="in_review">In Review</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="cancelled">Cancelled</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadRequests} />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No requests found"
          description="Try clearing your filters or submit a new request."
          action={
            <Link
              to="/requests/new"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Submit Request
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Request
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Type
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Details
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Requester
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Submitted
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.map((req) => (
                  <tr key={req._id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <Link to={`/requests/${req._id}`} className="hover:text-indigo-600">
                        {req.title}
                      </Link>
                      <p className="text-xs text-slate-500">Stage: {formatLabel(req.currentStage)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatLabel(req.requestType)}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{getSummaryMetric(req)}</td>
                    <td className="px-4 py-3 text-slate-600">{req.requesterId?.name || '-'}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={req.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(req.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/requests/${req._id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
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
  );
}
