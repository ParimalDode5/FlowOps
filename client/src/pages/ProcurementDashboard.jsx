import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  PackageCheck,
  Truck,
  FileSpreadsheet,
  CheckCircle2,
  ClipboardList,
  Plus,
  Send,
  X
} from 'lucide-react';
import {
  getProcurementDashboardApi,
  getProcurementPurchasesApi,
  addQuotationApi,
  selectSupplierApi,
  createPurchaseOrderApi,
  recordDeliveryApi,
  closePurchaseApi
} from '../services/procurement.service';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { extractErrorMessage } from '../services/api';
import StatCard from '../components/ui/StatCard';
import StatusBadge from '../components/ui/StatusBadge';
import { LoadingSkeleton, ErrorBanner, EmptyState } from '../components/ui/StateDisplay';
import { formatCurrency, formatDate, formatLabel } from '../utils/formatters';

export default function ProcurementDashboard() {
  const { organization, user } = useAuth();
  const { showToast } = useToast();
  const currency = organization?.currency || 'INR';

  const [dashboard, setDashboard] = useState(null);
  const [purchases, setPurchases] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [activePurchase, setActivePurchase] = useState(null);
  const [modalMode, setModalMode] = useState(null); // 'quotation' | 'select' | 'po' | 'delivery' | 'close'
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [quoteForm, setQuoteForm] = useState({
    supplierName: '',
    quotedAmount: '',
    currency,
    deliveryEstimate: '',
    validityDate: '',
    comments: ''
  });
  const [selectForm, setSelectForm] = useState({ quotationId: '', selectionReason: '' });
  const [poForm, setPoForm] = useState({
    poNumber: '',
    selectedSupplier: '',
    orderDate: new Date().toISOString().slice(0, 10),
    expectedDeliveryDate: '',
    procurementNotes: ''
  });
  const [deliveryForm, setDeliveryForm] = useState({ receivedQuantity: 1, note: '' });
  const [closeNotes, setCloseNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dash, list] = await Promise.all([
        getProcurementDashboardApi(),
        getProcurementPurchasesApi({
          ...(statusFilter ? { procurementStatus: statusFilter } : {}),
          ...(search ? { search } : {})
        })
      ]);
      setDashboard(dash);
      setPurchases(list);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load Procurement workspace'));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openModal = (purchase, mode) => {
    const life = purchase.purchaseLifecycle || {};
    setActivePurchase(purchase);
    setModalMode(mode);
    setFile(null);

    if (mode === 'quotation') {
      setQuoteForm({
        supplierName: purchase.payload?.preferredVendor || '',
        quotedAmount: purchase.payload?.estimatedCost || '',
        currency: purchase.payload?.currency || currency,
        deliveryEstimate: '',
        validityDate: '',
        comments: ''
      });
    } else if (mode === 'select') {
      setSelectForm({
        quotationId: life.selectedQuotationId || life.quotations?.[0]?.quotationId || '',
        selectionReason: life.selectionReason || ''
      });
    } else if (mode === 'po') {
      setPoForm({
        poNumber: life.poNumber || `PO-${Date.now().toString().slice(-6)}`,
        selectedSupplier: life.selectedSupplier || purchase.payload?.preferredVendor || '',
        orderDate: new Date().toISOString().slice(0, 10),
        expectedDeliveryDate: '',
        procurementNotes: life.procurementNotes || ''
      });
    } else if (mode === 'delivery') {
      const ordered = Number(life.orderedQuantity || purchase.payload?.quantity || 1);
      const delivered = Number(life.deliveredQuantity || 0);
      setDeliveryForm({ receivedQuantity: Math.max(ordered - delivered, 1), note: '' });
    } else if (mode === 'close') {
      setCloseNotes(life.procurementNotes || '');
    }
  };

  const closeModal = () => {
    setActivePurchase(null);
    setModalMode(null);
    setFile(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!activePurchase || submitting) return;
    setSubmitting(true);
    try {
      if (modalMode === 'quotation') {
        await addQuotationApi(activePurchase._id, quoteForm, file);
        showToast('Supplier quotation recorded', 'success');
      } else if (modalMode === 'select') {
        await selectSupplierApi(activePurchase._id, selectForm);
        showToast('Recommended supplier selected', 'success');
      } else if (modalMode === 'po') {
        await createPurchaseOrderApi(activePurchase._id, poForm, file);
        showToast('Purchase order placed', 'success');
      } else if (modalMode === 'delivery') {
        await recordDeliveryApi(activePurchase._id, deliveryForm, file);
        showToast('Delivery quantity recorded', 'success');
      } else if (modalMode === 'close') {
        await closePurchaseApi(activePurchase._id, { procurementNotes: closeNotes });
        showToast('Purchase completed and closed', 'success');
      }
      closeModal();
      await loadData();
    } catch (err) {
      showToast(extractErrorMessage(err, 'Procurement update failed'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !dashboard) return <LoadingSkeleton rows={6} />;
  if (error) return <ErrorBanner message={error} onRetry={loadData} />;

  const m = dashboard?.metrics || {};

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Procurement &amp; Purchasing Workspace</h1>
        <p className="text-sm text-slate-600">
          Manage vendor quotations, supplier selection, purchase orders, and delivery fulfillment.
        </p>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="New Requisitions" value={m.newRequisitions ?? 0} icon={ClipboardList} tone="amber" />
        <StatCard label="Pending Procurement Review" value={m.pendingProcurementReview ?? 0} icon={FileSpreadsheet} tone="indigo" />
        <StatCard label="Waiting Budget Approval" value={m.waitingBudgetApproval ?? 0} icon={ShoppingCart} tone="amber" />
        <StatCard label="Approved Purchases" value={m.approvedPurchases ?? 0} icon={CheckCircle2} tone="emerald" />
        <StatCard label="Orders Placed" value={m.ordersPlaced ?? 0} icon={Truck} tone="indigo" />
        <StatCard label="Pending Deliveries" value={m.pendingDeliveries ?? 0} icon={Truck} tone="amber" />
        <StatCard label="Partially Received" value={m.partiallyReceivedOrders ?? 0} icon={PackageCheck} tone="amber" />
        <StatCard label="Completed Purchases" value={m.completedPurchases ?? 0} icon={PackageCheck} tone="emerald" />
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Purchase Requisitions &amp; Orders</h2>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            placeholder="Search purchase item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            <option value="">All Procurement States</option>
            <option value="not_started">Not Started</option>
            <option value="pending_review">Pending Review</option>
            <option value="ordered">Ordered</option>
            <option value="partially_received">Partially Received</option>
            <option value="received">Received</option>
            <option value="closed">Closed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {purchases.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No purchase requisitions match filters"
          description="Submitted and approved purchase requisitions appear here for vendor quoting and order tracking."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Requisition
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Est. Cost &amp; Qty
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Approval State
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Procurement State
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-slate-500">
                    PO / Fulfillment
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.map((p) => {
                  const life = p.purchaseLifecycle || {};
                  const isSelf = String(p.requesterId?._id || p.requesterId) === String(user?._id);
                  const orderedQty = life.orderedQuantity || p.payload?.quantity || 1;
                  const deliveredQty = life.deliveredQuantity || 0;
                  const isOpen = !['rejected', 'cancelled'].includes(p.status) && life.procurementStatus !== 'closed';
                  const canCreatePo =
                    p.status === 'approved' &&
                    !isSelf &&
                    ['not_started', 'pending_review'].includes(life.procurementStatus || 'not_started');
                  const canRecordDelivery = ['ordered', 'partially_received'].includes(life.procurementStatus);
                  const canClose = life.procurementStatus === 'received';

                  return (
                    <tr key={p._id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/requests/${p._id}`} className="font-semibold text-indigo-600 hover:underline">
                          {p.title}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {p.requesterId?.name} · {formatLabel(p.payload?.category)}
                          {life.quotations?.length > 0 && ` · ${life.quotations.length} quote(s)`}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {formatCurrency(p.payload?.estimatedCost || 0, p.payload?.currency || currency)}
                        <p className="text-xs text-slate-500">Qty: {p.payload?.quantity}</p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={life.approvalStatus || p.status} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={life.procurementStatus || 'not_started'} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {life.poNumber ? (
                          <div>
                            <p className="font-mono font-semibold text-slate-900">PO #{life.poNumber}</p>
                            <p>{life.selectedSupplier}</p>
                            <p>
                              Delivered: {deliveredQty}/{orderedQty}
                            </p>
                          </div>
                        ) : life.selectedSupplier ? (
                          <span>Vendor: {life.selectedSupplier}</span>
                        ) : (
                          <span className="text-slate-400">Awaiting vendor / PO</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {isOpen && (
                            <button
                              type="button"
                              onClick={() => openModal(p, 'quotation')}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <Plus className="h-3 w-3" /> Quote
                            </button>
                          )}
                          {isOpen && life.quotations?.length > 0 && !life.poNumber && (
                            <button
                              type="button"
                              onClick={() => openModal(p, 'select')}
                              className="rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              Select Vendor
                            </button>
                          )}
                          {canCreatePo && (
                            <button
                              type="button"
                              onClick={() => openModal(p, 'po')}
                              className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                            >
                              Place PO
                            </button>
                          )}
                          {canRecordDelivery && (
                            <button
                              type="button"
                              onClick={() => openModal(p, 'delivery')}
                              className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                            >
                              Record Delivery
                            </button>
                          )}
                          {canClose && (
                            <button
                              type="button"
                              onClick={() => openModal(p, 'close')}
                              className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Close Purchase
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Action Modal */}
      {activePurchase && modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {modalMode === 'quotation'
                  ? 'Add Supplier Quotation'
                  : modalMode === 'select'
                  ? 'Select Recommended Supplier'
                  : modalMode === 'po'
                  ? 'Create Purchase Order'
                  : modalMode === 'delivery'
                  ? 'Record Delivery'
                  : 'Close Purchase'}
              </h3>
              <button type="button" onClick={closeModal} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Item: <strong>{activePurchase.payload?.itemName}</strong> (Qty {activePurchase.payload?.quantity})
            </p>

            {modalMode === 'quotation' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Supplier Name *</label>
                  <input
                    required
                    value={quoteForm.supplierName}
                    onChange={(e) => setQuoteForm({ ...quoteForm, supplierName: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Quoted Amount ({currency}) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      value={quoteForm.quotedAmount}
                      onChange={(e) => setQuoteForm({ ...quoteForm, quotedAmount: e.target.value })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Delivery Estimate</label>
                    <input
                      value={quoteForm.deliveryEstimate}
                      onChange={(e) => setQuoteForm({ ...quoteForm, deliveryEstimate: e.target.value })}
                      placeholder="5-7 business days"
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Validity Date</label>
                  <input
                    type="date"
                    value={quoteForm.validityDate}
                    onChange={(e) => setQuoteForm({ ...quoteForm, validityDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Comments</label>
                  <textarea
                    rows={2}
                    value={quoteForm.comments}
                    onChange={(e) => setQuoteForm({ ...quoteForm, comments: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Quotation PDF/Image (optional)</label>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-xs text-slate-600"
                  />
                </div>
              </>
            )}

            {modalMode === 'select' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Quotation *</label>
                  <select
                    required
                    value={selectForm.quotationId}
                    onChange={(e) => setSelectForm({ ...selectForm, quotationId: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {(activePurchase.purchaseLifecycle?.quotations || []).map((q) => (
                      <option key={q.quotationId} value={q.quotationId}>
                        {q.supplierName} — {formatCurrency(q.quotedAmount, q.currency || currency)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Selection Reason *</label>
                  <textarea
                    required
                    minLength={3}
                    rows={3}
                    value={selectForm.selectionReason}
                    onChange={(e) => setSelectForm({ ...selectForm, selectionReason: e.target.value })}
                    placeholder="Best SLA, warranty terms, and lowest total cost..."
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            {modalMode === 'po' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700">PO Number *</label>
                  <input
                    required
                    value={poForm.poNumber}
                    onChange={(e) => setPoForm({ ...poForm, poNumber: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Selected Supplier *</label>
                  <input
                    required
                    value={poForm.selectedSupplier}
                    onChange={(e) => setPoForm({ ...poForm, selectedSupplier: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Order Date</label>
                    <input
                      type="date"
                      value={poForm.orderDate}
                      onChange={(e) => setPoForm({ ...poForm, orderDate: e.target.value })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Expected Delivery</label>
                    <input
                      type="date"
                      value={poForm.expectedDeliveryDate}
                      onChange={(e) => setPoForm({ ...poForm, expectedDeliveryDate: e.target.value })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">PO Document (optional)</label>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-xs text-slate-600"
                  />
                </div>
              </>
            )}

            {modalMode === 'delivery' && (
              <>
                <p className="text-xs text-slate-500">
                  Delivered so far: {activePurchase.purchaseLifecycle?.deliveredQuantity || 0} /{' '}
                  {activePurchase.purchaseLifecycle?.orderedQuantity || activePurchase.payload?.quantity}
                </p>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Received Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={deliveryForm.receivedQuantity}
                    onChange={(e) =>
                      setDeliveryForm({ ...deliveryForm, receivedQuantity: e.target.value })
                    }
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Delivery / Invoice Note</label>
                  <textarea
                    rows={2}
                    value={deliveryForm.note}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, note: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Delivery Evidence / Invoice</label>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-xs text-slate-600"
                  />
                </div>
              </>
            )}

            {modalMode === 'close' && (
              <div>
                <label className="block text-xs font-medium text-slate-700">Closure Notes (optional)</label>
                <textarea
                  rows={3}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="All units inspected and accepted..."
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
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
                <span>{submitting ? 'Saving...' : 'Confirm'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
