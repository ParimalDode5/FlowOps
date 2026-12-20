import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Receipt, ShoppingCart, Upload, Send, Paperclip, X } from 'lucide-react';
import { submitRequestApi } from '../services/request.service';
import { getWorkflowsApi } from '../services/ops.service';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { extractErrorMessage } from '../services/api';
import { formatCurrency, formatFileSize, formatLabel } from '../utils/formatters';

const DEFAULT_MAX_FILE_MB = 5;
const ALLOWED_EXT_REGEX = /\.(pdf|jpg|jpeg|png|webp)$/i;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

const DEFAULT_LEAVE_TYPES = ['annual', 'sick', 'casual', 'parental', 'unpaid'];
const DEFAULT_EXPENSE_CATEGORIES = [
  { key: 'travel', label: 'Travel' },
  { key: 'meals', label: 'Meals' },
  { key: 'software', label: 'Software' },
  { key: 'equipment', label: 'Equipment' },
  { key: 'office_supplies', label: 'Office Supplies' },
  { key: 'other', label: 'Other' }
];
const DEFAULT_PURCHASE_CATEGORIES = [
  { key: 'hardware', label: 'Hardware' },
  { key: 'software', label: 'Software' },
  { key: 'furniture', label: 'Furniture' },
  { key: 'services', label: 'Services' },
  { key: 'other', label: 'Other' }
];

function computeLeaveDays(startDate, endDate) {
  if (!startDate || !endDate || endDate < startDate) return 0;
  const s = new Date(startDate);
  const e = new Date(endDate);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
  return Math.floor((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

export default function SubmitRequest() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { organization, refreshUnreadCount } = useAuth();

  const [requestType, setRequestType] = useState('leave');
  const [workflows, setWorkflows] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const [idempotencyKey] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const leaveFileInputRef = useRef(null);
  const expenseFileInputRef = useRef(null);
  const purchaseFileInputRef = useRef(null);

  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'annual',
    startDate: '',
    endDate: '',
    reason: '',
    comments: ''
  });
  const [leaveFile, setLeaveFile] = useState(null);

  const [expenseForm, setExpenseForm] = useState({
    expenseTitle: '',
    expenseCategory: 'travel',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    description: '',
    businessJustification: '',
    costCenter: ''
  });
  const [receiptFile, setReceiptFile] = useState(null);

  const [purchaseForm, setPurchaseForm] = useState({
    itemName: '',
    description: '',
    category: 'hardware',
    quantity: 1,
    unitPrice: '',
    estimatedCost: '',
    costCenter: '',
    requiredByDate: '',
    preferredVendor: '',
    businessJustification: ''
  });
  const [purchaseFile, setPurchaseFile] = useState(null);

  useEffect(() => {
    getWorkflowsApi()
      .then(setWorkflows)
      .catch(() => {});
  }, []);

  const currentWorkflow = workflows.find((w) => w.workflowType === requestType);
  const leaveWorkflow = workflows.find((w) => w.workflowType === 'leave');
  const expenseWorkflow = workflows.find((w) => w.workflowType === 'expense');
  const purchaseWorkflow = workflows.find((w) => w.workflowType === 'purchase');

  const leaveTypeOptions = leaveWorkflow?.config?.leaveTypes?.length
    ? leaveWorkflow.config.leaveTypes.filter((lt) => lt.enabled !== false)
    : (leaveWorkflow?.config?.allowedLeaveTypes?.length
        ? leaveWorkflow.config.allowedLeaveTypes
        : DEFAULT_LEAVE_TYPES
      ).map((key) => ({ key, label: `${formatLabel(key)} Leave` }));

  const expenseCategoryOptions = expenseWorkflow?.config?.expenseCategories?.length
    ? expenseWorkflow.config.expenseCategories.filter((c) => c.enabled !== false)
    : DEFAULT_EXPENSE_CATEGORIES;

  const purchaseCategoryOptions = purchaseWorkflow?.config?.purchaseCategories?.length
    ? purchaseWorkflow.config.purchaseCategories.filter((c) => c.enabled !== false)
    : DEFAULT_PURCHASE_CATEGORIES;

  useEffect(() => {
    if (leaveTypeOptions.length > 0 && !leaveTypeOptions.some((lt) => lt.key === leaveForm.leaveType)) {
      setLeaveForm((prev) => ({ ...prev, leaveType: leaveTypeOptions[0].key }));
    }
  }, [leaveTypeOptions, leaveForm.leaveType]);

  useEffect(() => {
    if (
      expenseCategoryOptions.length > 0 &&
      !expenseCategoryOptions.some((c) => c.key === expenseForm.expenseCategory)
    ) {
      setExpenseForm((prev) => ({ ...prev, expenseCategory: expenseCategoryOptions[0].key }));
    }
  }, [expenseCategoryOptions, expenseForm.expenseCategory]);

  useEffect(() => {
    if (
      purchaseCategoryOptions.length > 0 &&
      !purchaseCategoryOptions.some((c) => c.key === purchaseForm.category)
    ) {
      setPurchaseForm((prev) => ({ ...prev, category: purchaseCategoryOptions[0].key }));
    }
  }, [purchaseCategoryOptions, purchaseForm.category]);

  const maxAttachmentMb = Math.min(
    Number(currentWorkflow?.config?.maxAttachmentSizeMb) || DEFAULT_MAX_FILE_MB,
    DEFAULT_MAX_FILE_MB
  );
  const maxFileBytes = maxAttachmentMb * 1024 * 1024;
  const currency = organization?.currency || 'INR';

  const formatRuleCondition = (cond) => {
    if (!cond?.field) return '';
    const opLabel =
      cond.operator === 'gt'
        ? '>'
        : cond.operator === 'gte'
        ? '>='
        : cond.operator === 'lt'
        ? '<'
        : cond.operator === 'lte'
        ? '<='
        : cond.operator === 'neq'
        ? '!='
        : '=';
    const isMoneyField = cond.field === 'amount' || cond.field === 'estimatedCost';
    const valStr = isMoneyField ? formatCurrency(cond.value, currency) : String(cond.value ?? '');
    return `${formatLabel(cond.field)} ${opLabel} ${valStr}`;
  };

  const renderPolicyBanner = (wf) => {
    if (!wf) return null;
    if (wf.executionMode === 'graph' && wf.graph?.nodes?.length > 0) {
      const approvalLabels = wf.graph.nodes
        .filter((n) => n.type === 'approval')
        .map((n) => n.label || n.config?.stageName || 'Approval');
      const condSummaries = wf.graph.nodes
        .filter((n) => n.type === 'condition' && n.config?.field)
        .map((n) => formatRuleCondition(n.config));
      return (
        <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-indigo-900 space-y-1">
          <p>
            <strong>Active Flow (Visual Graph v{wf.version}):</strong>{' '}
            {approvalLabels.length > 0
              ? approvalLabels.join(' · ')
              : 'Configured graph approval nodes'}
            {condSummaries.length > 0 ? ` · Conditions: ${condSummaries.join('; ')}` : ''}.
          </p>
          {wf.workflowType === 'expense' && wf.config?.maxAmount ? (
            <p className="text-indigo-800">
              Allowed amount: {formatCurrency(wf.config?.minAmount ?? 1, currency)} –{' '}
              {formatCurrency(wf.config.maxAmount, currency)}.
            </p>
          ) : null}
          {wf.workflowType === 'purchase' && wf.config?.maxPurchaseAmount ? (
            <p className="text-indigo-800">
              Maximum allowed purchase cost: {formatCurrency(wf.config.maxPurchaseAmount, currency)}.
            </p>
          ) : null}
        </div>
      );
    }

    const stages = [...(wf.approvalStages || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
    return (
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-indigo-900 space-y-1">
        <p>
          <strong>Active Approval Flow (v{wf.version}):</strong>{' '}
          {stages.length > 0
            ? stages
                .map((s, idx) => {
                  const cond = s.condition?.enabled
                    ? ` (when ${formatRuleCondition(s.condition)})`
                    : '';
                  return `${idx + 1}. ${s.name}${cond}`;
                })
                .join(' → ')
            : 'No approval stages configured.'}
        </p>
        {wf.workflowType === 'expense' && wf.config?.maxAmount ? (
          <p className="text-indigo-800">
            Allowed amount: {formatCurrency(wf.config?.minAmount ?? 1, currency)} –{' '}
            {formatCurrency(wf.config.maxAmount, currency)}.
          </p>
        ) : null}
        {wf.workflowType === 'purchase' && wf.config?.maxPurchaseAmount ? (
          <p className="text-indigo-800">
            Maximum allowed purchase cost: {formatCurrency(wf.config.maxPurchaseAmount, currency)}.
          </p>
        ) : null}
      </div>
    );
  };

  const selectedLeaveMeta = leaveTypeOptions.find((lt) => lt.key === leaveForm.leaveType);
  const leaveDays = computeLeaveDays(leaveForm.startDate, leaveForm.endDate);
  const leaveDocRequired = Boolean(
    selectedLeaveMeta?.requiresDocument ||
      leaveWorkflow?.config?.documentRequirementMode === 'mandatory' ||
      (Number(selectedLeaveMeta?.documentRequiredAfterDays) > 0 &&
        leaveDays > Number(selectedLeaveMeta.documentRequiredAfterDays))
  );

  const expenseAmountNum = Number(expenseForm.amount || 0);
  const receiptMode = expenseWorkflow?.config?.receiptRequirement || 'optional';
  const receiptThreshold = Number(expenseWorkflow?.config?.receiptRequiredAboveAmount ?? 0);
  const receiptRequired = Boolean(
    receiptMode === 'mandatory' ||
      (receiptMode === 'above_threshold' && expenseAmountNum > receiptThreshold)
  );

  const purchaseCostNum = Number(purchaseForm.estimatedCost || 0);
  const quoteMode = purchaseWorkflow?.config?.quotationRequirement || 'optional';
  const quoteThreshold = Number(purchaseWorkflow?.config?.quotationRequiredAboveAmount ?? 10000);
  const purchaseDocRequired = Boolean(
    purchaseWorkflow?.config?.supportingDocRequired ||
      quoteMode === 'mandatory' ||
      (quoteMode === 'above_threshold' && purchaseCostNum > quoteThreshold)
  );

  const validateAndSelectFile = (file, setter, inputRef) => {
    setFileError('');
    if (!file) return;

    const validExt = ALLOWED_EXT_REGEX.test(file.name || '');
    const validMime = ALLOWED_MIME_TYPES.has(file.type);
    if (!validExt || !validMime) {
      setter(null);
      if (inputRef?.current) inputRef.current.value = '';
      setFileError('Unsupported file format. Please upload a PDF, JPG, JPEG, PNG, or WEBP file.');
      return;
    }

    if (file.size > maxFileBytes) {
      setter(null);
      if (inputRef?.current) inputRef.current.value = '';
      setFileError(`File exceeds the ${maxAttachmentMb} MB maximum size limit.`);
      return;
    }

    setter(file);
  };

  const clearSelectedFile = (setter, inputRef) => {
    setter(null);
    setFileError('');
    if (inputRef?.current) inputRef.current.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    setError('');
    setSubmitting(true);
    try {
      let payload;
      if (requestType === 'leave') {
        if (leaveForm.endDate < leaveForm.startDate) {
          throw new Error('End date cannot be before start date');
        }
        payload = leaveForm;
      } else if (requestType === 'expense') {
        if (Number(expenseForm.amount) <= 0) {
          throw new Error('Expense amount must be greater than zero');
        }
        payload = { ...expenseForm, amount: Number(expenseForm.amount) };
      } else {
        if (Number(purchaseForm.estimatedCost) <= 0 || Number(purchaseForm.quantity) <= 0) {
          throw new Error('Quantity and estimated cost must be positive');
        }
        payload = {
          ...purchaseForm,
          quantity: Number(purchaseForm.quantity),
          estimatedCost: Number(purchaseForm.estimatedCost),
          ...(purchaseForm.unitPrice ? { unitPrice: Number(purchaseForm.unitPrice) } : {}),
          ...(purchaseForm.requiredByDate ? { requiredByDate: purchaseForm.requiredByDate } : { requiredByDate: null })
        };
      }

      const result = await submitRequestApi({
        requestType,
        payload,
        idempotencyKey,
        attachmentFile: requestType === 'leave' ? leaveFile : requestType === 'purchase' ? purchaseFile : null,
        receiptFile: requestType === 'expense' ? receiptFile : null
      });

      await refreshUnreadCount();
      showToast('Request submitted and workflow started', 'success');
      navigate(`/requests/${result.request._id}`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to submit request'));
    } finally {
      setSubmitting(false);
    }
  };

  const types = [
    { id: 'leave', label: 'Leave Request', icon: Calendar, desc: 'Annual, sick, or casual time off' },
    { id: 'expense', label: 'Expense Reimbursement', icon: Receipt, desc: 'Travel, meals, software & receipts' },
    { id: 'purchase', label: 'Purchase Request', icon: ShoppingCart, desc: 'Equipment, services & procurement' }
  ];

  const renderFileSelector = ({
    label,
    hint,
    file,
    onChange,
    onRemove,
    inputRef,
    inputId
  }) => (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-700">
        {label} <span className="text-slate-400 font-normal">({hint})</span>
      </label>

      {!file ? (
        <label
          htmlFor={inputId}
          className="mt-1 flex items-center gap-2.5 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-600 cursor-pointer hover:bg-slate-50"
        >
          <Upload className="h-4 w-4 text-slate-400" />
          <span>Choose a supporting document...</span>
        </label>
      ) : (
        <div className="mt-1 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm">
          <div className="flex items-center gap-2.5 min-w-0">
            <Paperclip className="h-4 w-4 text-indigo-600 shrink-0" />
            <span className="truncate font-medium text-slate-900">{file.name}</span>
            <span className="text-xs text-slate-500 shrink-0">({formatFileSize(file.size)})</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor={inputId}
              className="cursor-pointer rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Replace
            </label>
            <button
              type="button"
              onClick={onRemove}
              className="inline-flex items-center gap-1 rounded border border-rose-200 bg-white px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
              aria-label="Remove attachment"
            >
              <X className="h-3.5 w-3.5" /> Remove
            </button>
          </div>
        </div>
      )}

      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png,.webp"
        onChange={onChange}
        className="hidden"
      />
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Submit New Request</h1>
        <p className="text-sm text-slate-600">
          Choose a request template. FlowOps will automatically assign and track the approval workflow.
        </p>
      </div>

      {/* Type Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {types.map((t) => {
          const Icon = t.icon;
          const active = requestType === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setRequestType(t.id);
                setError('');
                setFileError('');
              }}
              className={`rounded-xl border p-4 text-left transition-all ${
                active
                  ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? 'text-indigo-600' : 'text-slate-500'}`} />
              <p className="mt-2.5 text-sm font-semibold text-slate-900">{t.label}</p>
              <p className="mt-0.5 text-xs text-slate-500">{t.desc}</p>
            </button>
          );
        })}
      </div>

      {currentWorkflow && !currentWorkflow.isActive && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          The <strong>{currentWorkflow.name}</strong> workflow is currently deactivated by an administrator.
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        {(error || fileError) && (
          <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error || fileError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {requestType === 'leave' && (
            <>
              {renderPolicyBanner(leaveWorkflow)}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Leave Type</label>
                  <select
                    value={leaveForm.leaveType}
                    onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {leaveTypeOptions.map((lt) => (
                      <option key={lt.key} value={lt.key}>
                        {lt.name || lt.label || formatLabel(lt.key)}
                      </option>
                    ))}
                  </select>
                  {selectedLeaveMeta?.description && (
                    <p className="mt-1 text-[11px] text-slate-500">{selectedLeaveMeta.description}</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Start Date</label>
                  <input
                    type="date"
                    required
                    value={leaveForm.startDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">End Date</label>
                  <input
                    type="date"
                    required
                    value={leaveForm.endDate}
                    onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Reason</label>
                <textarea
                  required
                  rows={3}
                  minLength={5}
                  value={leaveForm.reason}
                  onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                  placeholder="Provide a brief reason for your leave request"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Additional Comments <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  value={leaveForm.comments}
                  onChange={(e) => setLeaveForm({ ...leaveForm, comments: e.target.value })}
                  placeholder="Handover coverage or contact details"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {renderFileSelector({
                label: 'Supporting Document',
                hint: `${leaveDocRequired ? 'required by policy' : 'optional'} · PDF, JPG, JPEG, PNG, WEBP up to ${maxAttachmentMb} MB`,
                file: leaveFile,
                onChange: (e) => validateAndSelectFile(e.target.files?.[0], setLeaveFile, leaveFileInputRef),
                onRemove: () => clearSelectedFile(setLeaveFile, leaveFileInputRef),
                inputRef: leaveFileInputRef,
                inputId: 'leave-attachment-input'
              })}
            </>
          )}

          {requestType === 'expense' && (
            <>
              {renderPolicyBanner(expenseWorkflow)}

              <div>
                <label className="block text-sm font-medium text-slate-700">Expense Title</label>
                <input
                  required
                  minLength={3}
                  value={expenseForm.expenseTitle}
                  onChange={(e) => setExpenseForm({ ...expenseForm, expenseTitle: e.target.value })}
                  placeholder="Client travel & hotel stay"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Category</label>
                  <select
                    value={expenseForm.expenseCategory}
                    onChange={(e) => setExpenseForm({ ...expenseForm, expenseCategory: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {expenseCategoryOptions.map((cat) => (
                      <option key={cat.key} value={cat.key}>
                        {cat.name || cat.label || formatLabel(cat.key)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Amount ({currency})</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                    placeholder="4500"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Expense Date</label>
                  <input
                    type="date"
                    required
                    value={expenseForm.expenseDate}
                    onChange={(e) => setExpenseForm({ ...expenseForm, expenseDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Description</label>
                <textarea
                  required
                  rows={3}
                  minLength={5}
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                  placeholder="Describe the business purpose of this expense"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Cost Center / Department <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    value={expenseForm.costCenter}
                    onChange={(e) => setExpenseForm({ ...expenseForm, costCenter: e.target.value })}
                    placeholder="e.g. Engineering / Sales Ops"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Business Justification <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    value={expenseForm.businessJustification}
                    onChange={(e) =>
                      setExpenseForm({ ...expenseForm, businessJustification: e.target.value })
                    }
                    placeholder="Client engagement / project milestone"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {renderFileSelector({
                label: 'Receipt Attachment',
                hint: `${receiptRequired ? 'required by policy' : 'optional'} · PDF, JPG, JPEG, PNG, WEBP up to ${maxAttachmentMb} MB`,
                file: receiptFile,
                onChange: (e) => validateAndSelectFile(e.target.files?.[0], setReceiptFile, expenseFileInputRef),
                onRemove: () => clearSelectedFile(setReceiptFile, expenseFileInputRef),
                inputRef: expenseFileInputRef,
                inputId: 'expense-receipt-input'
              })}
            </>
          )}

          {requestType === 'purchase' && (
            <>
              {renderPolicyBanner(purchaseWorkflow)}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Item Name</label>
                  <input
                    required
                    minLength={2}
                    value={purchaseForm.itemName}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, itemName: e.target.value })}
                    placeholder="MacBook Pro 14-inch or JetBrains License"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Department / Cost Center <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    value={purchaseForm.costCenter}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, costCenter: e.target.value })}
                    placeholder="Engineering / IT Ops"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Item Description &amp; Specs <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  value={purchaseForm.description}
                  onChange={(e) => setPurchaseForm({ ...purchaseForm, description: e.target.value })}
                  placeholder="Model, configuration, or subscription tier"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">Category</label>
                  <select
                    value={purchaseForm.category}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, category: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {purchaseCategoryOptions.map((cat) => (
                      <option key={cat.key} value={cat.key}>
                        {cat.name || cat.label || formatLabel(cat.key)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={purchaseForm.quantity}
                    onChange={(e) => {
                      const nextQty = e.target.value;
                      setPurchaseForm((prev) => ({
                        ...prev,
                        quantity: nextQty,
                        estimatedCost:
                          prev.unitPrice && Number(nextQty) > 0
                            ? String(Number(prev.unitPrice) * Number(nextQty))
                            : prev.estimatedCost
                      }));
                    }}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Unit Price ({currency})</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={purchaseForm.unitPrice}
                    onChange={(e) => {
                      const nextUnit = e.target.value;
                      setPurchaseForm((prev) => ({
                        ...prev,
                        unitPrice: nextUnit,
                        estimatedCost:
                          nextUnit && Number(prev.quantity) > 0
                            ? String(Number(nextUnit) * Number(prev.quantity))
                            : prev.estimatedCost
                      }));
                    }}
                    placeholder="Optional"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">Est. Total ({currency})</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={purchaseForm.estimatedCost}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, estimatedCost: e.target.value })}
                    placeholder="25000"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Required By Date <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="date"
                    value={purchaseForm.requiredByDate}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, requiredByDate: e.target.value })}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Preferred Vendor <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    value={purchaseForm.preferredVendor}
                    onChange={(e) => setPurchaseForm({ ...purchaseForm, preferredVendor: e.target.value })}
                    placeholder="Dell / Apple Enterprise / AWS"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700">Business Justification</label>
                <textarea
                  required
                  rows={3}
                  minLength={5}
                  value={purchaseForm.businessJustification}
                  onChange={(e) =>
                    setPurchaseForm({ ...purchaseForm, businessJustification: e.target.value })
                  }
                  placeholder="Explain why this purchase is needed"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              {renderFileSelector({
                label: 'Quotation / Supporting Document',
                hint: `${purchaseDocRequired ? 'required by policy' : 'optional'} · PDF, JPG, JPEG, PNG, WEBP up to ${maxAttachmentMb} MB`,
                file: purchaseFile,
                onChange: (e) => validateAndSelectFile(e.target.files?.[0], setPurchaseFile, purchaseFileInputRef),
                onRemove: () => clearSelectedFile(setPurchaseFile, purchaseFileInputRef),
                inputRef: purchaseFileInputRef,
                inputId: 'purchase-attachment-input'
              })}
            </>
          )}

          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('/requests')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || (currentWorkflow && !currentWorkflow.isActive)}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? 'Submitting...' : 'Submit Request'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
