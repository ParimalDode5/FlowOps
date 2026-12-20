import { useEffect, useState, useCallback, Suspense, lazy } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Clock, CheckCircle2, FileText, Paperclip, Check, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  getRequestDetailsApi,
  fetchRequestAttachmentApi,
  getRequestAttachmentUrlApi,
  respondExpenseInfoApi,
  cancelRequestApi
} from '../services/request.service';
import { approveTaskApi, rejectTaskApi } from '../services/approval.service';
import { extractErrorMessage } from '../services/api';
import StatusBadge from '../components/ui/StatusBadge';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { LoadingSkeleton, ErrorBanner } from '../components/ui/StateDisplay';
import { formatCurrency, formatDate, formatDateTime, formatFileSize, formatLabel } from '../utils/formatters';

const ExecutionGraphViewer = lazy(() => import('../components/workflows/ExecutionGraphViewer'));
import LinearExecutionTimeline from '../components/workflows/LinearExecutionTimeline';

export default function RequestDetails() {
  const { id } = useParams();
  const { user, organization, refreshUnreadCount } = useAuth();
  const { showToast } = useToast();

  const [details, setDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const [decisionComment, setDecisionComment] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [deciding, setDeciding] = useState(false);

  const [infoReplyNote, setInfoReplyNote] = useState('');
  const [submittingInfoReply, setSubmittingInfoReply] = useState(false);

  const loadDetails = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getRequestDetailsApi(id);
      setDetails(data);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load request details'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await cancelRequestApi(id);
      await refreshUnreadCount();
      showToast('Request cancelled', 'info');
      setCancelOpen(false);
      await loadDetails();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Could not cancel request'), 'error');
    } finally {
      setCancelling(false);
    }
  };

  const handleOpenAttachment = async () => {
    try {
      const urlInfo = await getRequestAttachmentUrlApi(id).catch(() => null);
      if (urlInfo?.storageProvider === 's3' && urlInfo?.downloadUrl) {
        window.open(urlInfo.downloadUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      const blob = await fetchRequestAttachmentApi(id);
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(extractErrorMessage(err, 'Unable to load attachment'), 'error');
    }
  };

  const handleDecision = async (action) => {
    if (!details?.actionableTaskId || deciding) return;
    setDecisionError('');

    const trimmedComment = decisionComment.trim();
    if (action === 'reject' && trimmedComment.length < 3) {
      setDecisionError('Please provide a rejection reason of at least 3 characters.');
      return;
    }
    if (action === 'approve' && actionableTask?.requireComment && !trimmedComment) {
      setDecisionError('An approval comment is required for this stage.');
      return;
    }

    setDeciding(true);
    try {
      if (action === 'approve') {
        await approveTaskApi(details.actionableTaskId, trimmedComment);
        showToast('Approval recorded successfully', 'success');
      } else {
        await rejectTaskApi(details.actionableTaskId, trimmedComment);
        showToast('Request rejected and workflow terminated', 'info');
      }
      setDecisionComment('');
      await Promise.all([loadDetails(), refreshUnreadCount()]);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Could not process approval decision');
      setDecisionError(msg);
      showToast(msg, 'error');
      await loadDetails();
    } finally {
      setDeciding(false);
    }
  };

  const handleInfoReplySubmit = async (e) => {
    e.preventDefault();
    if (submittingInfoReply || infoReplyNote.trim().length < 2) return;
    setSubmittingInfoReply(true);
    try {
      await respondExpenseInfoApi(id, { responseNote: infoReplyNote.trim() });
      setInfoReplyNote('');
      showToast('Additional information sent to Finance', 'success');
      await loadDetails();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Failed to submit response'), 'error');
    } finally {
      setSubmittingInfoReply(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorBanner message={error} onRetry={loadDetails} />;
  if (!details) return null;

  const { request, execution, tasks, activityLogs, actionableTaskId } = details;
  const currency = organization?.currency || 'INR';
  const isOwnerOfRequest = String(request.requesterId?._id) === String(user?._id);
  const canCancel = isOwnerOfRequest && ['pending', 'in_review'].includes(request.status);

  const actionableTask = actionableTaskId
    ? tasks.find((t) => String(t._id) === String(actionableTaskId) && t.status === 'pending')
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <Link
            to="/requests"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Requests
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold text-slate-900">{request.title}</h1>
            <StatusBadge status={request.status} />
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {formatLabel(request.requestType)} submitted by {request.requesterId?.name} on{' '}
            {formatDateTime(request.createdAt)}
          </p>
        </div>

        {canCancel && (
          <button
            type="button"
            onClick={() => setCancelOpen(true)}
            className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
          >
            Cancel Request
          </button>
        )}
      </div>

      {/* Approval Decision Panel — visible ONLY to authorized users with a pending task */}
      {actionableTask && execution?.status === 'waiting_for_approval' && (() => {
        const isActionableOverdue =
          Boolean(actionableTask.dueAt) && new Date(actionableTask.dueAt) < new Date();
        return (
        <section
          className={`rounded-xl border p-5 shadow-sm space-y-3 ${
            isActionableOverdue ? 'border-rose-300 bg-rose-50/40' : 'border-indigo-200 bg-indigo-50/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Approval Decision Required · {actionableTask.stepName}
              </h2>
              <p className="text-xs text-slate-600">
                Review the request details below and approve or reject this stage.
                {actionableTask.dueAt && (
                  <span className={isActionableOverdue ? ' text-rose-700 font-semibold' : ''}>
                    {' '}
                    · Due {formatDateTime(actionableTask.dueAt)}
                  </span>
                )}
              </p>
            </div>
            <StatusBadge status={isActionableOverdue ? 'overdue' : actionableTask.status} />
          </div>

          {decisionError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
              {decisionError}
            </div>
          )}

          <div>
            <label htmlFor="decision-comment" className="block text-xs font-medium text-slate-700 mb-1">
              Decision Comment{' '}
              <span className="text-slate-500 font-normal">
                {actionableTask.requireComment
                  ? '(required for approval and rejection)'
                  : '(optional for approval, required for rejection)'}
              </span>
            </label>
            <textarea
              id="decision-comment"
              rows={2}
              value={decisionComment}
              onChange={(e) => {
                setDecisionComment(e.target.value);
                if (decisionError) setDecisionError('');
              }}
              placeholder={
                actionableTask.requireComment
                  ? 'Enter required approval comment or a reason for rejection...'
                  : 'Add approval notes or a reason for rejection...'
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2.5">
            <button
              type="button"
              disabled={deciding}
              onClick={() => handleDecision('reject')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              <span>{deciding ? 'Submitting...' : 'Reject'}</span>
            </button>
            <button
              type="button"
              disabled={deciding}
              onClick={() => handleDecision('approve')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{deciding ? 'Submitting...' : 'Approve'}</span>
            </button>
          </div>
        </section>
        );
      })()}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Details & Approval Stages */}
        <div className="lg:col-span-2 space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <FileText className="h-4 w-4 text-indigo-600" /> Request Information
            </h2>

            {request.requestType === 'leave' && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-slate-500">Leave Type</dt>
                  <dd className="font-medium text-slate-900">{formatLabel(request.payload?.leaveType)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Duration</dt>
                  <dd className="font-medium text-slate-900">
                    {formatDate(request.payload?.startDate)} to {formatDate(request.payload?.endDate)} (
                    {request.payload?.totalDays || 1} day(s))
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Reason</dt>
                  <dd className="mt-1 text-slate-900">{request.payload?.reason}</dd>
                </div>
                {request.payload?.comments && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Comments</dt>
                    <dd className="mt-1 text-slate-700">{request.payload.comments}</dd>
                  </div>
                )}
                {request.attachment?.originalName && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Supporting Document</dt>
                    <dd className="mt-1">
                      <button
                        type="button"
                        onClick={handleOpenAttachment}
                        className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline font-medium"
                      >
                        <Paperclip className="h-4 w-4" />
                        <span>{request.attachment.originalName}</span>
                        {request.attachment.size ? (
                          <span className="text-xs text-slate-500 font-normal">
                            ({formatFileSize(request.attachment.size)})
                          </span>
                        ) : null}
                      </button>
                    </dd>
                  </div>
                )}
              </dl>
            )}

            {request.requestType === 'expense' && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-slate-500">Category</dt>
                  <dd className="font-medium text-slate-900">{formatLabel(request.payload?.expenseCategory)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Amount</dt>
                  <dd className="font-semibold text-slate-900">
                    {formatCurrency(request.payload?.amount, currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Expense Date</dt>
                  <dd className="font-medium text-slate-900">{formatDate(request.payload?.expenseDate)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Description</dt>
                  <dd className="mt-1 text-slate-900">{request.payload?.description}</dd>
                </div>
                {request.attachment?.originalName && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Receipt Attachment</dt>
                    <dd className="mt-1">
                      <button
                        type="button"
                        onClick={handleOpenAttachment}
                        className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline font-medium"
                      >
                        <Paperclip className="h-4 w-4" />
                        <span>{request.attachment.originalName}</span>
                      </button>
                    </dd>
                  </div>
                )}
              </dl>
            )}

            {request.requestType === 'purchase' && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-slate-500">Item</dt>
                  <dd className="font-medium text-slate-900">{request.payload?.itemName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Category & Quantity</dt>
                  <dd className="font-medium text-slate-900">
                    {formatLabel(request.payload?.category)} · Qty {request.payload?.quantity}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Estimated Cost</dt>
                  <dd className="font-semibold text-slate-900">
                    {formatCurrency(request.payload?.estimatedCost, currency)}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Business Justification</dt>
                  <dd className="mt-1 text-slate-900">{request.payload?.businessJustification}</dd>
                </div>
                {request.attachment?.originalName && (
                  <div className="sm:col-span-2">
                    <dt className="text-slate-500">Quotation / Supporting Document</dt>
                    <dd className="mt-1">
                      <button
                        type="button"
                        onClick={handleOpenAttachment}
                        className="inline-flex items-center gap-1.5 text-indigo-600 hover:underline font-medium"
                      >
                        <Paperclip className="h-4 w-4" />
                        <span>{request.attachment.originalName}</span>
                        {request.attachment.size ? (
                          <span className="text-xs text-slate-500 font-normal">
                            ({formatFileSize(request.attachment.size)})
                          </span>
                        ) : null}
                      </button>
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </section>

          {/* Expense Reimbursement Lifecycle */}
          {request.requestType === 'expense' && request.expenseLifecycle && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Expense Approval &amp; Reimbursement Tracking
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">Approval:</span>
                  <StatusBadge status={request.expenseLifecycle.approvalStatus || request.status} />
                  <span className="text-xs text-slate-500">Reimbursement:</span>
                  <StatusBadge status={request.expenseLifecycle.reimbursementStatus || 'not_eligible'} />
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500">Finance Queue</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {formatLabel(request.expenseLifecycle.financeQueueStatus || 'none')}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Transaction Reference</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">
                    {request.expenseLifecycle.transactionReference || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Payment Date</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {request.expenseLifecycle.paymentDate
                      ? formatDate(request.expenseLifecycle.paymentDate)
                      : '-'}
                  </dd>
                </div>
              </dl>

              {request.expenseLifecycle.requestedInfoMessage && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>Finance Info Request:</strong> {request.expenseLifecycle.requestedInfoMessage}
                </div>
              )}

              {request.expenseLifecycle.approvalStatus === 'needs_information' && isOwnerOfRequest && (
                <form onSubmit={handleInfoReplySubmit} className="space-y-2 border-t border-slate-100 pt-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Submit Clarification to Finance
                  </label>
                  <textarea
                    required
                    minLength={2}
                    rows={2}
                    value={infoReplyNote}
                    onChange={(e) => setInfoReplyNote(e.target.value)}
                    placeholder="Provide requested receipt explanation or invoice details..."
                    className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={submittingInfoReply}
                    className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {submittingInfoReply ? 'Sending...' : 'Send Response'}
                  </button>
                </form>
              )}
            </section>
          )}

          {/* Purchase & Procurement Lifecycle */}
          {request.requestType === 'purchase' && request.purchaseLifecycle && (
            <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Purchase Approval &amp; Procurement Fulfillment
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">Approval:</span>
                  <StatusBadge status={request.purchaseLifecycle.approvalStatus || request.status} />
                  <span className="text-xs text-slate-500">Fulfillment:</span>
                  <StatusBadge status={request.purchaseLifecycle.procurementStatus || 'not_started'} />
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500">PO Number</dt>
                  <dd className="font-mono text-slate-900 mt-0.5">
                    {request.purchaseLifecycle.poNumber || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Selected Supplier</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {request.purchaseLifecycle.selectedSupplier || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Delivered Qty</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {request.purchaseLifecycle.deliveredQuantity || 0} /{' '}
                    {request.purchaseLifecycle.orderedQuantity || request.payload?.quantity || 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Expected Delivery</dt>
                  <dd className="text-slate-900 mt-0.5">
                    {request.purchaseLifecycle.expectedDeliveryDate
                      ? formatDate(request.purchaseLifecycle.expectedDeliveryDate)
                      : '-'}
                  </dd>
                </div>
              </dl>

              {request.purchaseLifecycle.quotations?.length > 0 && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Vendor Quotations ({request.purchaseLifecycle.quotations.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {request.purchaseLifecycle.quotations.map((q) => (
                      <div
                        key={q.quotationId}
                        className={`rounded-lg border p-2.5 text-xs ${
                          q.quotationId === request.purchaseLifecycle.selectedQuotationId
                            ? 'border-indigo-300 bg-indigo-50/50'
                            : 'border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>{q.supplierName}</span>
                          <span>{formatCurrency(q.quotedAmount, q.currency || currency)}</span>
                        </div>
                        {q.deliveryEstimate && (
                          <p className="text-slate-500 mt-0.5">ETA: {q.deliveryEstimate}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Approval Stages */}
          <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <CheckCircle2 className="h-4 w-4 text-indigo-600" /> Approval Stages
            </h2>
            {tasks.length === 0 ? (
              <p className="text-sm text-slate-500">No approval tasks generated.</p>
            ) : (
              <div className="space-y-3">
                {tasks.map((task) => {
                  const isTaskOverdue =
                    task.status === 'pending' && Boolean(task.dueAt) && new Date(task.dueAt) < new Date();
                  return (
                  <div
                    key={task._id}
                    className={`rounded-lg border p-4 ${
                      isTaskOverdue ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{task.stepName}</p>
                        <p className="text-xs text-slate-500">
                          Assigned to {task.assigneeId?.name} ({formatLabel(task.assigneeRole)})
                          {task.dueAt && (
                            <span className={isTaskOverdue ? ' text-rose-700 font-medium' : ''}>
                              {' '}
                              · Due {formatDateTime(task.dueAt)}
                            </span>
                          )}
                        </p>
                      </div>
                      <StatusBadge status={isTaskOverdue ? 'overdue' : task.status} />
                    </div>
                    {task.decisionComment && (
                      <p className="mt-2 rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        “{task.decisionComment}”
                      </p>
                    )}
                    {task.decidedAt && (
                      <p className="mt-2 text-[11px] text-slate-400">
                        Decided by {task.decidedBy?.name} on {formatDateTime(task.decidedAt)}
                      </p>
                    )}
                  </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Execution & Activity Timeline */}
        <div className="space-y-6">
          {execution && (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900">Workflow Execution</h2>
                <StatusBadge status={execution.status} />
              </div>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Template</dt>
                  <dd className="font-medium text-slate-900">
                    {execution.workflowSnapshot?.name} (v{execution.workflowSnapshot?.version})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Current Step</dt>
                  <dd className="font-medium text-slate-900">{execution.currentStepName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Started</dt>
                  <dd className="text-slate-700">{formatDateTime(execution.startedAt)}</dd>
                </div>
                {execution.completedAt && (
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Completed</dt>
                    <dd className="text-slate-700">{formatDateTime(execution.completedAt)}</dd>
                  </div>
                )}
              </dl>
              {execution.error?.message && (
                <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                  {execution.error.message}
                </div>
              )}
              {execution.workflowSnapshot?.executionMode === 'graph' &&
              execution.workflowSnapshot?.graph?.nodes?.length > 0 ? (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700 mb-2">Execution Path</p>
                  <Suspense fallback={<div className="text-xs text-slate-400">Loading path...</div>}>
                    <ExecutionGraphViewer execution={execution} />
                  </Suspense>
                </div>
              ) : (
                <div className="mt-4 pt-3 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700 mb-2">Execution Timeline</p>
                  <LinearExecutionTimeline execution={execution} tasks={tasks} />
                </div>
              )}
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2 mb-4">
              <Clock className="h-4 w-4 text-indigo-600" /> Activity Timeline
            </h2>
            <ol className="relative border-l border-slate-200 ml-2 space-y-4">
              {activityLogs.map((log) => (
                <li key={log._id} className="pl-4 relative">
                  <span className="absolute -left-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-indigo-600 ring-4 ring-white" />
                  <p className="text-xs font-medium text-slate-900">{log.description}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {log.actorId?.name || 'System'} · {formatDateTime(log.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this request?"
        message="Cancelling stops the workflow execution and closes any pending approval tasks."
        confirmLabel="Yes, cancel request"
        tone="danger"
        loading={cancelling}
        onConfirm={handleCancel}
        onCancel={() => setCancelOpen(false)}
      />
    </div>
  );
}
