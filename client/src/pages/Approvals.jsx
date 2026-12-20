import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Check, X, Eye, Filter } from 'lucide-react';
import {
  getMyApprovalTasksApi,
  approveTaskApi,
  rejectTaskApi
} from '../services/approval.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatCurrency, formatDateTime, formatLabel } from '../utils/formatters';

export default function Approvals() {
  const { organization, refreshUnreadCount } = useAuth();
  const { showToast } = useToast();

  const [tasks, setTasks] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activeDecision, setActiveDecision] = useState(null); // { task, action: 'approve'|'reject' }
  const [comment, setComment] = useState('');
  const [processing, setProcessing] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (fromDate) params.fromDate = fromDate;
      if (toDate) params.toDate = toDate;
      const list = await getMyApprovalTasksApi(params);
      setTasks(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load approval tasks'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, fromDate, toDate]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const openDecisionDialog = (task, action) => {
    setActiveDecision({ task, action });
    setComment('');
  };

  const handleDecisionConfirm = async () => {
    if (!activeDecision) return;
    if (activeDecision.action === 'reject' && comment.trim().length < 3) {
      showToast('Please provide a brief rejection reason (at least 3 characters)', 'error');
      return;
    }
    if (activeDecision.action === 'approve' && activeDecision.task?.requireComment && !comment.trim()) {
      showToast('An approval comment is required for this stage', 'error');
      return;
    }

    setProcessing(true);
    try {
      if (activeDecision.action === 'approve') {
        await approveTaskApi(activeDecision.task._id, comment.trim());
        showToast('Approval recorded successfully', 'success');
      } else {
        await rejectTaskApi(activeDecision.task._id, comment.trim());
        showToast('Request rejected and workflow terminated', 'info');
      }
      setActiveDecision(null);
      await Promise.all([loadTasks(), refreshUnreadCount()]);
    } catch (err) {
      showToast(extractErrorMessage(err, 'Could not process decision'), 'error');
      await loadTasks();
    } finally {
      setProcessing(false);
    }
  };

  const currency = organization?.currency || 'INR';

  const getTaskSummary = (task) => {
    const req = task.requestId;
    if (!req) return '';
    if (req.requestType === 'expense') return formatCurrency(req.payload?.amount, currency);
    if (req.requestType === 'purchase') return formatCurrency(req.payload?.estimatedCost, currency);
    if (req.requestType === 'leave') return `${req.payload?.totalDays || 1} day(s) leave`;
    return '';
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Approval Inbox</h1>
        <p className="text-sm text-slate-600">
          Review pending requests assigned to you and inspect past approval decisions.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          <Filter className="h-4 w-4" />
          <span>Filters:</span>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700"
        >
          <option value="">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="cancelled">Cancelled</option>
        </select>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </div>

        {(statusFilter !== 'pending' || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setStatusFilter('pending');
              setFromDate('');
              setToDate('');
            }}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
          >
            Reset
          </button>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner message={error} onRetry={loadTasks} />
      ) : tasks.length === 0 ? (
        <EmptyState
          title="No approval tasks matching filters"
          description={
            statusFilter === 'pending'
              ? 'You have no pending approval tasks right now.'
              : 'Try adjusting your status or date range filters.'
          }
        />
      ) : (
        <div className="space-y-3">
          {tasks.map((task) => {
            const req = task.requestId;
            const isOverdue =
              task.status === 'pending' && Boolean(task.dueAt) && new Date(task.dueAt) < new Date();
            return (
              <div
                key={task._id}
                className={`rounded-xl border bg-white p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${
                  isOverdue ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                      {formatLabel(req?.requestType)}
                    </span>
                    <span className="text-xs font-medium text-slate-500">{task.stepName}</span>
                    <StatusBadge status={isOverdue ? 'overdue' : task.status} />
                    {isOverdue && (
                      <span className="text-[11px] font-medium text-rose-700">
                        Pending past deadline
                      </span>
                    )}
                    {task.requireComment && task.status === 'pending' && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        Comment required
                      </span>
                    )}
                  </div>

                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    {req?.title || 'Request'}
                  </h3>

                  <p className="text-xs text-slate-600">
                    Submitted by <strong>{req?.requesterId?.name}</strong> · {getTaskSummary(task)} ·
                    Created {formatDateTime(task.createdAt)}
                    {task.dueAt && (
                      <span className={isOverdue ? ' text-rose-700 font-semibold' : ''}>
                        {' '}
                        · Due {formatDateTime(task.dueAt)}
                      </span>
                    )}
                  </p>

                  {task.decisionComment && (
                    <p className="text-xs text-slate-700 bg-slate-50 rounded px-2.5 py-1.5 inline-block">
                      Comment: “{task.decisionComment}”
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {req?._id && (
                    <Link
                      to={`/requests/${req._id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> Details
                    </Link>
                  )}

                  {task.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openDecisionDialog(task, 'reject')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => openDecisionDialog(task, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(activeDecision)}
        title={
          activeDecision?.action === 'approve'
            ? `Approve "${activeDecision?.task?.requestId?.title}"?`
            : `Reject "${activeDecision?.task?.requestId?.title}"?`
        }
        message={
          activeDecision?.action === 'approve'
            ? 'Approving advances the workflow to the next configured stage or completes the request.'
            : 'Rejecting immediately terminates the workflow and notifies the employee.'
        }
        confirmLabel={activeDecision?.action === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
        tone={activeDecision?.action === 'reject' ? 'danger' : 'primary'}
        loading={processing}
        onConfirm={handleDecisionConfirm}
        onCancel={() => setActiveDecision(null)}
      >
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {activeDecision?.action === 'reject'
              ? 'Rejection Reason (required)'
              : activeDecision?.task?.requireComment
              ? 'Approval Comment (required)'
              : 'Approval Comment (optional)'}
          </label>
          <textarea
            rows={3}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={
              activeDecision?.action === 'reject'
                ? 'Explain why this request is being rejected...'
                : activeDecision?.task?.requireComment
                ? 'Enter required approval comment for this stage...'
                : 'Add an optional note for the requester...'
            }
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
