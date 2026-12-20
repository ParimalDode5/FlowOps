import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  CheckCircle2,
  Clock,
  AlertCircle,
  Paperclip,
  Send,
  ShieldCheck,
  X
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
import {
  getFinanceDashboardApi,
  getFinanceExpensesApi,
  reviewExpenseComplianceApi,
  requestExpenseInfoApi,
  processExpenseReimbursementApi
} from '../services/finance.service';
import {
  fetchRequestAttachmentApi,
  getRequestAttachmentUrlApi
} from '../services/request.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatCard from '../components/ui/StatCard';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatCurrency, formatDate, formatLabel } from '../utils/formatters';

export default function FinanceDashboard() {
  const { organization, user } = useAuth();
  const { showToast } = useToast();
  const currency = organization?.currency || 'INR';

  const [dashboard, setDashboard] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [reimbursementFilter, setReimbursementFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Action modal states
  const [activeExpense, setActiveExpense] = useState(null);
  const [modalMode, setModalMode] = useState(null); // 'reimburse' | 'info' | 'review'
  const [reimburseForm, setReimburseForm] = useState({
    reimbursementStatus: 'paid',
    transactionReference: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    note: ''
  });
  const [infoMessage, setInfoMessage] = useState('');
  const [reviewForm, setReviewForm] = useState({ policyCompliant: true, financeNotes: '' });
  const [submitting, setSubmitting] = useState(false);

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, list] = await Promise.all([
        getFinanceDashboardApi(),
        getFinanceExpensesApi({
          ...(reimbursementFilter ? { reimbursementStatus: reimbursementFilter } : {}),
          ...(search ? { search } : {})
        })
      ]);
      setDashboard(dash);
      setExpenses(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load Finance workspace'));
    } finally {
      setLoading(false);
    }
  }, [reimbursementFilter, search]);

  useEffect(() => {
    loadFinanceData();
  }, [loadFinanceData]);

  const handleOpenReceipt = async (expenseId) => {
    try {
      const urlInfo = await getRequestAttachmentUrlApi(expenseId).catch(() => null);
      if (urlInfo?.storageProvider === 's3' && urlInfo?.downloadUrl) {
        window.open(urlInfo.downloadUrl, '_blank', 'noopener,noreferrer');
        return;
      }
      const blob = await fetchRequestAttachmentApi(expenseId);
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(extractErrorMessage(err, 'Unable to open receipt'), 'error');
    }
  };

  const openModal = (expense, mode) => {
    setActiveExpense(expense);
    setModalMode(mode);
    if (mode === 'reimburse') {
      setReimburseForm({
        reimbursementStatus:
          expense.expenseLifecycle?.reimbursementStatus === 'pending_payment'
            ? 'processing'
            : 'paid',
        transactionReference: expense.expenseLifecycle?.transactionReference || '',
        paymentDate: new Date().toISOString().slice(0, 10),
        note: ''
      });
    } else if (mode === 'info') {
      setInfoMessage('');
    } else if (mode === 'review') {
      setReviewForm({
        policyCompliant: expense.expenseLifecycle?.policyCompliant !== false,
        financeNotes: expense.expenseLifecycle?.financeNotes || ''
      });
    }
  };

  const closeModal = () => {
    setActiveExpense(null);
    setModalMode(null);
  };

  const handleSubmitAction = async (e) => {
    e.preventDefault();
    if (!activeExpense || submitting) return;
    setSubmitting(true);
    try {
      if (modalMode === 'reimburse') {
        await processExpenseReimbursementApi(activeExpense._id, reimburseForm);
        showToast('Expense reimbursement updated', 'success');
      } else if (modalMode === 'info') {
        await requestExpenseInfoApi(activeExpense._id, infoMessage);
        showToast('Requested additional information from submitter', 'info');
      } else if (modalMode === 'review') {
        await reviewExpenseComplianceApi(activeExpense._id, reviewForm);
        showToast('Compliance review saved', 'success');
      }
      closeModal();
      await loadFinanceData();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Action failed'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !dashboard) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorBanner message={error} onRetry={loadFinanceData} />;

  const m = dashboard?.metrics || {};

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Finance &amp; Reimbursement Workspace</h1>
        <p className="text-sm text-slate-600">
          Review approved expenses, verify receipts &amp; policy compliance, and process employee reimbursements.
        </p>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Pending Finance Reviews"
          value={m.pendingFinanceReviews ?? 0}
          icon={Clock}
          tone="amber"
        />
        <StatCard
          label="Approved Expenses"
          value={m.approvedExpenses ?? 0}
          icon={CheckCircle2}
          tone="indigo"
        />
        <StatCard
          label="Pending Reimbursements"
          value={m.pendingReimbursements ?? 0}
          icon={AlertCircle}
          tone="amber"
        />
        <StatCard
          label="Paid Reimbursements"
          value={m.paidReimbursements ?? 0}
          icon={Wallet}
          tone="emerald"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Total Approved Amount"
          value={formatCurrency(m.totalApprovedAmount || 0, currency)}
          tone="indigo"
        />
        <StatCard
          label="Outstanding Reimbursement"
          value={formatCurrency(m.outstandingReimbursementAmount || 0, currency)}
          tone="amber"
        />
        <StatCard
          label="Rejected Expenses"
          value={m.rejectedExpenses ?? 0}
          tone="rose"
        />
      </div>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Approved Spend by Category</h2>
          {(dashboard?.byCategory || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">No approved expense data yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashboard.byCategory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tickFormatter={formatLabel} tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => formatCurrency(v, currency)} labelFormatter={formatLabel} />
                  <Bar dataKey="totalAmount" name="Approved Amount" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Monthly Approved vs Paid</h2>
          {(dashboard?.byMonth || []).length === 0 ? (
            <p className="text-sm text-slate-500 py-10 text-center">No monthly expense data yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashboard.byMonth}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => formatCurrency(v, currency)} />
                  <Bar dataKey="approvedAmount" name="Approved" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="paidAmount" name="Paid" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Filters & Queue */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Expense Reimbursement Queue</h2>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Search expense title..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            />
            <select
              value={reimbursementFilter}
              onChange={(e) => setReimbursementFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All Reimbursement States</option>
              <option value="pending_payment">Pending Payment</option>
              <option value="processing">Processing</option>
              <option value="on_hold">On Hold</option>
              <option value="paid">Paid</option>
              <option value="payment_failed">Payment Failed</option>
              <option value="not_eligible">Not Eligible</option>
            </select>
          </div>
        </div>

        {expenses.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No expense records match filters"
            description="Approved employee expenses appear here automatically once workflow approvals complete."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Expense &amp; Requester
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Amount
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Approval State
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Reimbursement State
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Payment Details
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.map((exp) => {
                    const life = exp.expenseLifecycle || {};
                    const isSelf = String(exp.requesterId?._id || exp.requesterId) === String(user?._id);
                    const canProcess = exp.status === 'approved' && life.reimbursementStatus !== 'paid' && !isSelf;

                    return (
                      <tr key={exp._id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <Link
                            to={`/requests/${exp._id}`}
                            className="font-semibold text-indigo-600 hover:underline"
                          >
                            {exp.title}
                          </Link>
                          <p className="text-xs text-slate-500">
                            {exp.requesterId?.name} · {formatLabel(exp.payload?.expenseCategory)} ·{' '}
                            {formatDate(exp.payload?.expenseDate)}
                          </p>
                          {exp.attachment?.originalName && (
                            <button
                              type="button"
                              onClick={() => handleOpenReceipt(exp._id)}
                              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-700 hover:underline"
                            >
                              <Paperclip className="h-3 w-3" /> {exp.attachment.originalName}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {formatCurrency(exp.payload?.amount || 0, exp.payload?.currency || currency)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={life.approvalStatus || exp.status} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={life.reimbursementStatus || 'not_eligible'} />
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {life.transactionReference ? (
                            <div>
                              <p className="font-mono text-slate-900">Ref: {life.transactionReference}</p>
                              {life.paymentDate && <p>{formatDate(life.paymentDate)}</p>}
                            </div>
                          ) : (
                            <span className="text-slate-400">Pending payment</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canProcess ? (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openModal(exp, 'review')}
                                className="rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Review
                              </button>
                              <button
                                type="button"
                                onClick={() => openModal(exp, 'info')}
                                className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                              >
                                Request Info
                              </button>
                              <button
                                type="button"
                                onClick={() => openModal(exp, 'reimburse')}
                                className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                              >
                                Reimburse
                              </button>
                            </div>
                          ) : (
                            <Link
                              to={`/requests/${exp._id}`}
                              className="text-xs font-medium text-slate-600 hover:text-indigo-600"
                            >
                              View Details
                            </Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Finance Action Modal */}
      {activeExpense && modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmitAction}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {modalMode === 'reimburse'
                  ? 'Process Reimbursement'
                  : modalMode === 'info'
                  ? 'Request Additional Information'
                  : 'Compliance Review'}
              </h3>
              <button type="button" onClick={closeModal} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Expense: <strong>{activeExpense.title}</strong> ({formatCurrency(activeExpense.payload?.amount, currency)})
            </p>

            {modalMode === 'reimburse' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Reimbursement Status</label>
                  <select
                    value={reimburseForm.reimbursementStatus}
                    onChange={(e) =>
                      setReimburseForm({ ...reimburseForm, reimbursementStatus: e.target.value })
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="pending_payment">Pending Payment</option>
                    <option value="processing">Processing</option>
                    <option value="paid">Paid</option>
                    <option value="on_hold">On Hold</option>
                    <option value="payment_failed">Payment Failed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Transaction Reference {reimburseForm.reimbursementStatus === 'paid' && '*'}
                  </label>
                  <input
                    required={reimburseForm.reimbursementStatus === 'paid'}
                    minLength={reimburseForm.reimbursementStatus === 'paid' ? 3 : 0}
                    value={reimburseForm.transactionReference}
                    onChange={(e) =>
                      setReimburseForm({ ...reimburseForm, transactionReference: e.target.value })
                    }
                    placeholder="UTR / NEFT / Wire Reference"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Payment Date</label>
                  <input
                    type="date"
                    value={reimburseForm.paymentDate}
                    onChange={(e) => setReimburseForm({ ...reimburseForm, paymentDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Notes (optional)</label>
                  <textarea
                    rows={2}
                    value={reimburseForm.note}
                    onChange={(e) => setReimburseForm({ ...reimburseForm, note: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            {modalMode === 'info' && (
              <div>
                <label className="block text-xs font-medium text-slate-700">Message to Employee *</label>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={infoMessage}
                  onChange={(e) => setInfoMessage(e.target.value)}
                  placeholder="Specify missing itemized receipt, tax invoice, or justification details..."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            {modalMode === 'review' && (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={reviewForm.policyCompliant}
                    onChange={(e) =>
                      setReviewForm({ ...reviewForm, policyCompliant: e.target.checked })
                    }
                  />
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span>Receipt &amp; expense details comply with company policy</span>
                </label>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Finance Review Notes</label>
                  <textarea
                    rows={3}
                    value={reviewForm.financeNotes}
                    onChange={(e) => setReviewForm({ ...reviewForm, financeNotes: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{submitting ? 'Saving...' : 'Save'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
