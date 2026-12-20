import { useState, useEffect, Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import {
  Save,
  UploadCloud,
  Eye,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  History,
  GitBranch,
  Maximize2
} from 'lucide-react';
import {
  saveWorkflowDraftApi,
  publishWorkflowApi,
  discardWorkflowDraftApi,
  previewWorkflowApi
} from '../../services/ops.service';
import { useToast } from '../../context/ToastContext';
import { extractErrorMessage } from '../../services/api';
import StatusBadge from '../ui/StatusBadge';
import ConfirmDialog from '../ui/ConfirmDialog';
import { formatDateTime, formatLabel } from '../../utils/formatters';

const VisualWorkflowEditor = lazy(() => import('./VisualWorkflowEditor'));

const CONDITION_FIELDS = {
  leave: [
    { value: 'leaveType', label: 'Leave Type (key)', kind: 'string' },
    { value: 'totalDays', label: 'Leave Duration (days)', kind: 'number' }
  ],
  expense: [
    { value: 'amount', label: 'Expense Amount', kind: 'number' },
    { value: 'expenseCategory', label: 'Expense Category (key)', kind: 'string' }
  ],
  purchase: [
    { value: 'estimatedCost', label: 'Estimated Cost', kind: 'number' },
    { value: 'category', label: 'Purchase Category (key)', kind: 'string' }
  ]
};

const NUMERIC_OPERATORS = [
  { value: 'gt', label: 'Greater than (>)' },
  { value: 'gte', label: 'At least (>=)' },
  { value: 'lte', label: 'At most (<=)' },
  { value: 'lt', label: 'Less than (<)' },
  { value: 'eq', label: 'Equals (=)' },
  { value: 'neq', label: 'Not equal (!=)' }
];

const STRING_OPERATORS = [
  { value: 'eq', label: 'Equals' },
  { value: 'neq', label: 'Does not equal' }
];

function extractSourceState(workflow) {
  const source = workflow?.draft?.hasDraft ? workflow.draft : workflow;
  return {
    name: source?.name || workflow?.name || '',
    description: source?.description || '',
    isActive: source?.isActive !== false,
    config: JSON.parse(JSON.stringify(source?.config || {})),
    approvalStages: JSON.parse(JSON.stringify(source?.approvalStages || [])),
    notifications: {
      notifySubmitterOnSubmit: true,
      notifyApproversOnAssign: true,
      notifyRequesterOnDecision: true,
      notifyAdminsOnFailure: true,
      ...(source?.notifications || {})
    }
  };
}

export default function WorkflowConfigWorkbench({
  workflow,
  members = [],
  currency = 'INR',
  onUpdated
}) {
  const { showToast } = useToast();
  const [activeSection, setActiveSection] = useState('general'); // 'general' | 'form' | 'rules' | 'flow' | 'notifications'
  const [state, setState] = useState(() => extractSourceState(workflow));
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [confirmSwitchToLinear, setConfirmSwitchToLinear] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setState(extractSourceState(workflow));
    setErrorMsg('');
  }, [workflow]);

  if (!workflow) return null;

  const wfType = workflow.workflowType;
  const approverMembers = members.filter(
    (m) =>
      m.status === 'active' &&
      (['owner', 'admin', 'hr', 'manager'].includes(m.role) ||
        (Array.isArray(m.capabilities) && m.capabilities.length > 0))
  );
  const selectableUsers =
    wfType === 'leave' || state.config?.allowHrApprover
      ? approverMembers
      : approverMembers.filter((m) => m.role !== 'hr');

  const buildPayload = () => ({
    name: state.name,
    description: state.description,
    isActive: state.isActive,
    executionMode: 'linear',
    config: state.config,
    approvalStages: state.approvalStages.map((s, idx) => ({ ...s, order: idx + 1 })),
    notifications: state.notifications
  });

  const handleSaveDraft = async () => {
    setErrorMsg('');
    setSavingDraft(true);
    try {
      const updated = await saveWorkflowDraftApi(workflow._id, buildPayload());
      showToast('Draft saved without modifying active published policy', 'success');
      if (onUpdated) await onUpdated(updated);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Failed to save draft');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const performPublishLinear = async () => {
    setErrorMsg('');
    setPublishing(true);
    try {
      const updated = await publishWorkflowApi(workflow._id, buildPayload());
      showToast(`Published "${updated.name}" as version ${updated.version}`, 'success');
      setConfirmSwitchToLinear(false);
      if (onUpdated) await onUpdated(updated);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Cannot publish workflow configuration');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handlePublish = async () => {
    if (workflow.executionMode === 'graph') {
      setConfirmSwitchToLinear(true);
      return;
    }
    await performPublishLinear();
  };

  const handleDiscardDraft = async () => {
    setErrorMsg('');
    try {
      const updated = await discardWorkflowDraftApi(workflow._id);
      showToast('Pending draft discarded', 'info');
      if (onUpdated) await onUpdated(updated);
    } catch (err) {
      showToast(extractErrorMessage(err, 'Could not discard draft'), 'error');
    }
  };

  const handlePreview = async () => {
    setErrorMsg('');
    try {
      const res = await previewWorkflowApi(workflow._id, buildPayload());
      setPreviewData(res.preview);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Preview validation failed');
      setErrorMsg(msg);
      showToast(msg, 'error');
    }
  };

  // Helpers for categories / leaveTypes
  const listKey =
    wfType === 'leave'
      ? 'leaveTypes'
      : wfType === 'expense'
      ? 'expenseCategories'
      : 'purchaseCategories';

  const items = state.config?.[listKey] || [];

  const updateItem = (idx, patch) => {
    const next = items.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    setState((prev) => ({
      ...prev,
      config: { ...prev.config, [listKey]: next }
    }));
  };

  const addCustomItem = () => {
    const nextIdx = items.length + 1;
    const newItem =
      wfType === 'leave'
        ? {
            key: `custom_leave_${nextIdx}`,
            name: `Custom Leave ${nextIdx}`,
            description: '',
            enabled: true,
            requiresDocument: false,
            documentRequiredAfterDays: null
          }
        : {
            key: `custom_cat_${nextIdx}`,
            name: `Custom Category ${nextIdx}`,
            description: '',
            enabled: true
          };

    setState((prev) => ({
      ...prev,
      config: { ...prev.config, [listKey]: [...items, newItem] }
    }));
  };

  const removeItem = (idx) => {
    if (items.length <= 1) return;
    setState((prev) => ({
      ...prev,
      config: { ...prev.config, [listKey]: items.filter((_, i) => i !== idx) }
    }));
  };

  // Helpers for Approval Stages
  const addStage = () => {
    const nextOrder = state.approvalStages.length + 1;
    const defaultRole = wfType === 'leave' ? 'hr' : 'admin';
    const newStage = {
      stageId: `stage_${Date.now().toString(36)}`,
      name: `Approval Stage ${nextOrder}`,
      order: nextOrder,
      approver: { type: 'role', value: defaultRole },
      condition: { enabled: false, field: '', operator: 'gt', value: null },
      required: true
    };
    setState((prev) => ({
      ...prev,
      approvalStages: [...prev.approvalStages, newStage]
    }));
  };

  const updateStage = (idx, patch) => {
    setState((prev) => ({
      ...prev,
      approvalStages: prev.approvalStages.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    }));
  };

  const moveStage = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= state.approvalStages.length) return;
    const copy = [...state.approvalStages];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setState((prev) => ({ ...prev, approvalStages: copy }));
  };

  const removeStage = (idx) => {
    if (state.approvalStages.length <= 1) return;
    setState((prev) => ({
      ...prev,
      approvalStages: prev.approvalStages.filter((_, i) => i !== idx)
    }));
  };

  const sections = [
    { id: 'general', label: '1. General' },
    { id: 'form', label: wfType === 'leave' ? '2. Leave Types & Form' : '2. Categories & Form' },
    { id: 'rules', label: '3. Rules & Limits' },
    { id: 'flow', label: '4. Approval Flow' },
    { id: 'notifications', label: '5. Notifications & Versions' },
    { id: 'visual', label: '6. Visual Builder' }
  ];

  const condFields = CONDITION_FIELDS[wfType] || [];

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold text-slate-900">{workflow.name}</h2>
            <StatusBadge status={workflow.isActive ? 'active' : 'inactive'} />
            <span className="rounded bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              Published v{workflow.version}
            </span>
            <span
              className={`rounded px-2.5 py-0.5 text-xs font-semibold ${
                workflow.executionMode === 'graph'
                  ? 'bg-violet-100 text-violet-800'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              Active Mode: {workflow.executionMode === 'graph' ? 'Visual Graph' : 'Linear Stages'}
            </span>
            {workflow.draft?.hasDraft && (
              <span className="rounded bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                Draft Pending ({workflow.draft.executionMode === 'graph' ? 'Graph' : 'Linear'})
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Last published {formatDateTime(workflow.publishedAt || workflow.updatedAt)}
            {workflow.publishedBy?.name ? ` by ${workflow.publishedBy.name}` : ''}. Active requests always preserve their submitted snapshot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/workflows/${workflow._id}/builder`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Maximize2 className="h-3.5 w-3.5 text-indigo-600" />
            Open Full-Screen Designer
          </Link>
          {workflow.draft?.hasDraft && (
            <button
              type="button"
              onClick={handleDiscardDraft}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Discard Draft
            </button>
          )}
          {activeSection !== 'visual' && (
            <>
              <button
                type="button"
                onClick={handlePreview}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" /> Preview Workflow
              </button>
              <button
                type="button"
                disabled={savingDraft || publishing}
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" /> {savingDraft ? 'Saving...' : 'Save Draft'}
              </button>
              <button
                type="button"
                disabled={savingDraft || publishing}
                onClick={handlePublish}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <UploadCloud className="h-3.5 w-3.5" />{' '}
                {publishing
                  ? 'Publishing...'
                  : workflow.executionMode === 'graph'
                  ? 'Switch to Linear & Publish'
                  : 'Publish Workflow'}
              </button>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2">
        {sections.map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setActiveSection(sec.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeSection === sec.id
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {sec.label}
          </button>
        ))}
      </div>

      {/* Section 1: General */}
      {activeSection === 'general' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700">Workflow Name</label>
              <input
                value={state.name}
                onChange={(e) => setState({ ...state, name: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Workflow Type</label>
              <input
                disabled
                value={formatLabel(wfType)}
                className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <textarea
              rows={2}
              value={state.description}
              onChange={(e) => setState({ ...state, description: e.target.value })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={state.isActive}
              onChange={(e) => setState({ ...state, isActive: e.target.checked })}
            />
            Enable {formatLabel(wfType)} requests for employees
          </label>
        </div>
      )}

      {/* Section 2: Request Form & Categories / Leave Types */}
      {activeSection === 'form' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {wfType === 'leave' ? 'Configured Leave Types' : 'Configured Categories'}
              </h3>
              <p className="text-xs text-slate-500">
                Add custom entries, rename labels, toggle availability, and configure per-type requirements.
              </p>
            </div>
            <button
              type="button"
              onClick={addCustomItem}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Plus className="h-3.5 w-3.5" /> Add {wfType === 'leave' ? 'Leave Type' : 'Category'}
            </button>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => (
              <div key={item.key + idx} className="rounded-lg border border-slate-200 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">Display Name</label>
                    <input
                      value={item.name}
                      onChange={(e) => updateItem(idx, { name: e.target.value })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">Key</label>
                    <input
                      value={item.key}
                      onChange={(e) => updateItem(idx, { key: e.target.value })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-4 sm:pt-5 gap-3">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={item.enabled !== false}
                        onChange={(e) => updateItem(idx, { enabled: e.target.checked })}
                      />
                      Enabled
                    </label>
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="text-rose-600 hover:text-rose-800 p-1"
                        title="Remove"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600">Description</label>
                  <input
                    value={item.description || ''}
                    onChange={(e) => updateItem(idx, { description: e.target.value })}
                    placeholder="Optional policy description shown or documented for this option"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>

                {wfType === 'leave' && (
                  <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-100 text-xs">
                    <label className="inline-flex items-center gap-2 text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(item.requiresDocument)}
                        onChange={(e) => updateItem(idx, { requiresDocument: e.target.checked })}
                      />
                      Always require supporting document
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-600">Or require document if duration &gt;</span>
                      <input
                        type="number"
                        min="0"
                        max="365"
                        placeholder="e.g. 2"
                        value={item.documentRequiredAfterDays ?? ''}
                        onChange={(e) =>
                          updateItem(idx, {
                            documentRequiredAfterDays: e.target.value === '' ? null : Number(e.target.value)
                          })
                        }
                        className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                      />
                      <span className="text-slate-500">days</span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-4">
            {wfType === 'leave' && (
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(state.config?.formConfig?.requireComments)}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: {
                        ...prev.config,
                        formConfig: { ...prev.config?.formConfig, requireComments: e.target.checked }
                      }
                    }))
                  }
                />
                Require additional comments field on Leave submissions
              </label>
            )}
            {wfType === 'expense' && (
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={state.config?.formConfig?.requireDescription !== false}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: {
                        ...prev.config,
                        formConfig: { ...prev.config?.formConfig, requireDescription: e.target.checked }
                      }
                    }))
                  }
                />
                Require detailed description on Expense submissions
              </label>
            )}
            {wfType === 'purchase' && (
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={state.config?.formConfig?.requireBusinessJustification !== false}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: {
                        ...prev.config,
                        formConfig: {
                          ...prev.config?.formConfig,
                          requireBusinessJustification: e.target.checked
                        }
                      }
                    }))
                  }
                />
                Require business justification on Purchase submissions
              </label>
            )}
          </div>
        </div>
      )}

      {/* Section 3: Rules & Limits */}
      {activeSection === 'rules' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          {wfType === 'leave' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Minimum Advance Notice (days)
                </label>
                <input
                  type="number"
                  min="0"
                  max="90"
                  value={state.config?.minimumNoticeDays ?? 0}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, minimumNoticeDays: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Max Consecutive Leave Duration (days)
                </label>
                <input
                  type="number"
                  min="1"
                  max="365"
                  value={state.config?.maxLeaveDays ?? 30}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxLeaveDays: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Supporting Document Policy
                </label>
                <select
                  value={state.config?.documentRequirementMode || 'optional'}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, documentRequirementMode: e.target.value }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="optional">Optional (unless required by leave type/duration)</option>
                  <option value="conditional">Conditional (per leave type & duration rules)</option>
                  <option value="mandatory">Mandatory for all leave requests</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Max Attachment Size (MB, up to 5)
                </label>
                <input
                  type="number"
                  min="1"
                  max="5"
                  value={state.config?.maxAttachmentSizeMb ?? 5}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxAttachmentSizeMb: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="sm:col-span-2 inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(state.config?.allowPastDates)}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, allowPastDates: e.target.checked }
                    }))
                  }
                />
                Allow backdated leave submissions
              </label>
            </div>
          )}

          {wfType === 'expense' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Minimum Allowed Amount ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  value={state.config?.minAmount ?? 1}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, minAmount: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Maximum Allowed Amount ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  value={state.config?.maxAmount ?? 10000000}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxAmount: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Receipt Requirement
                </label>
                <select
                  value={state.config?.receiptRequirement || 'optional'}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, receiptRequirement: e.target.value }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="optional">Optional</option>
                  <option value="above_threshold">Mandatory above threshold</option>
                  <option value="mandatory">Mandatory for all expenses</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Receipt Mandatory Above ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  value={state.config?.receiptRequiredAboveAmount ?? 0}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, receiptRequiredAboveAmount: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Max Receipt Size (MB, up to 5)
                </label>
                <input
                  type="number"
                  min="1"
                  max="5"
                  value={state.config?.maxAttachmentSizeMb ?? 5}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxAttachmentSizeMb: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700 pt-6">
                <input
                  type="checkbox"
                  checked={Boolean(state.config?.allowHrApprover)}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, allowHrApprover: e.target.checked }
                    }))
                  }
                />
                Explicitly allow HR approvers on Expense stages
              </label>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700">
                  Default Finance Processor (Optional)
                </label>
                <select
                  value={state.config?.defaultFinanceAssigneeMembershipId || ''}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: {
                        ...prev.config,
                        defaultFinanceAssigneeMembershipId: e.target.value || null
                      }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Shared Finance Queue (All Finance Members)</option>
                  {members
                    .filter(
                      (m) =>
                        m.status === 'active' &&
                        Array.isArray(m.capabilities) &&
                        m.capabilities.includes('finance')
                    )
                    .map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name} ({formatLabel(m.role)})
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  When selected, approved expenses are assigned directly to this Finance capability member.
                </p>
              </div>
            </div>
          )}

          {wfType === 'purchase' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Maximum Purchase Amount ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  value={state.config?.maxPurchaseAmount ?? 50000000}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxPurchaseAmount: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Quotation Document Rule
                </label>
                <select
                  value={state.config?.quotationRequirement || 'optional'}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, quotationRequirement: e.target.value }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="optional">Optional</option>
                  <option value="above_threshold">Mandatory above amount</option>
                  <option value="mandatory">Mandatory for all purchases</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Quotation Mandatory Above ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  value={state.config?.quotationRequiredAboveAmount ?? 10000}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, quotationRequiredAboveAmount: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Max Document Size (MB, up to 5)
                </label>
                <input
                  type="number"
                  min="1"
                  max="5"
                  value={state.config?.maxAttachmentSizeMb ?? 5}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, maxAttachmentSizeMb: Number(e.target.value) }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(state.config?.supportingDocRequired)}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, supportingDocRequired: e.target.checked }
                    }))
                  }
                />
                Always require supporting documentation
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(state.config?.allowHrApprover)}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: { ...prev.config, allowHrApprover: e.target.checked }
                    }))
                  }
                />
                Explicitly allow HR approvers on Purchase stages
              </label>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700">
                  Default Procurement Owner (Optional)
                </label>
                <select
                  value={state.config?.defaultProcurementAssigneeMembershipId || ''}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      config: {
                        ...prev.config,
                        defaultProcurementAssigneeMembershipId: e.target.value || null
                      }
                    }))
                  }
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Shared Procurement Queue (All Procurement Members)</option>
                  {members
                    .filter(
                      (m) =>
                        m.status === 'active' &&
                        Array.isArray(m.capabilities) &&
                        m.capabilities.includes('procurement')
                    )
                    .map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name} ({formatLabel(m.role)})
                      </option>
                    ))}
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  When selected, approved purchase requisitions are assigned directly to this Procurement capability member.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 4: Approval Flow */}
      {activeSection === 'flow' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-indigo-600" /> Ordered Approval Stages
              </h3>
              <p className="text-xs text-slate-500">
                Requests execute through these stages sequentially. Stages with conditions run only when the rule matches.
              </p>
            </div>
            <button
              type="button"
              onClick={addStage}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Add Stage
            </button>
          </div>

          <div className="space-y-3">
            {state.approvalStages.map((stage, idx) => {
              const condFieldMeta =
                condFields.find((f) => f.value === stage.condition?.field) || condFields[0];
              const isStringField = condFieldMeta?.kind === 'string';
              const ops = isStringField ? STRING_OPERATORS : NUMERIC_OPERATORS;

              return (
                <div key={stage.stageId || idx} className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">
                      Stage {idx + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveStage(idx, -1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        title="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === state.approvalStages.length - 1}
                        onClick={() => moveStage(idx, 1)}
                        className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                        title="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      {state.approvalStages.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeStage(idx)}
                          className="rounded border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                          title="Remove stage"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Stage Name</label>
                      <input
                        value={stage.name}
                        onChange={(e) => updateStage(idx, { name: e.target.value })}
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Approver Type</label>
                      <select
                        value={stage.approver?.type || 'reporting_manager'}
                        onChange={(e) => {
                          const nextType = e.target.value;
                          const defaultVal =
                            nextType === 'reporting_manager'
                              ? 'manager'
                              : nextType === 'capability'
                              ? 'finance'
                              : nextType === 'role'
                              ? wfType === 'leave'
                                ? 'hr'
                                : 'owner'
                              : selectableUsers[0]?.userId || '';
                          updateStage(idx, { approver: { type: nextType, value: defaultVal } });
                        }}
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                      >
                        <option value="reporting_manager">Reporting Manager</option>
                        <option value="role">Organization Role</option>
                        <option value="capability">Operational Capability</option>
                        <option value="user">Specific Member</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600">Assigned To</label>
                      {stage.approver?.type === 'reporting_manager' ? (
                        <input
                          disabled
                          value="Requester's Reporting Manager"
                          className="mt-1 block w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-sm text-slate-600"
                        />
                      ) : stage.approver?.type === 'capability' ? (
                        <select
                          value={stage.approver?.value || 'finance'}
                          onChange={(e) =>
                            updateStage(idx, {
                              approver: { type: 'capability', value: e.target.value }
                            })
                          }
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                        >
                          <option value="finance">Finance Capability</option>
                          <option value="procurement">Procurement Capability</option>
                        </select>
                      ) : stage.approver?.type === 'role' ? (
                        <select
                          value={stage.approver?.value || 'owner'}
                          onChange={(e) =>
                            updateStage(idx, {
                              approver: { type: 'role', value: e.target.value }
                            })
                          }
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                        >
                          <option value="owner">Owner</option>
                          <option value="admin">Admin</option>
                          {(wfType === 'leave' || state.config?.allowHrApprover) && (
                            <option value="hr">HR</option>
                          )}
                          <option value="manager">Manager (Reporting)</option>
                        </select>
                      ) : (
                        <select
                          value={stage.approver?.value || ''}
                          onChange={(e) =>
                            updateStage(idx, {
                              approver: { type: 'user', value: e.target.value }
                            })
                          }
                          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                        >
                          <option value="">Select active member...</option>
                          {selectableUsers.map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.name} ({formatLabel(m.role)})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* Condition Editor */}
                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={Boolean(stage.condition?.enabled)}
                        onChange={(e) =>
                          updateStage(idx, {
                            condition: {
                              enabled: e.target.checked,
                              field: stage.condition?.field || condFields[0]?.value || '',
                              operator: stage.condition?.operator || (condFields[0]?.kind === 'string' ? 'eq' : 'gt'),
                              value: stage.condition?.value ?? (condFields[0]?.kind === 'string' ? '' : 0)
                            }
                          })
                        }
                      />
                      Apply conditional rule to this stage
                    </label>

                    {stage.condition?.enabled && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <select
                          value={stage.condition.field}
                          onChange={(e) => {
                            const nextMeta = condFields.find((f) => f.value === e.target.value);
                            updateStage(idx, {
                              condition: {
                                ...stage.condition,
                                field: e.target.value,
                                operator: nextMeta?.kind === 'string' ? 'eq' : 'gt',
                                value: nextMeta?.kind === 'string' ? '' : 0
                              }
                            });
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {condFields.map((f) => (
                            <option key={f.value} value={f.value}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={stage.condition.operator}
                          onChange={(e) =>
                            updateStage(idx, {
                              condition: { ...stage.condition, operator: e.target.value }
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          {ops.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type={isStringField ? 'text' : 'number'}
                          value={stage.condition.value ?? ''}
                          placeholder={isStringField ? 'e.g. sick' : 'Threshold'}
                          onChange={(e) =>
                            updateStage(idx, {
                              condition: {
                                ...stage.condition,
                                value: isStringField ? e.target.value : Number(e.target.value)
                              }
                            })
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 5: Notifications & Version History */}
      {activeSection === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Notification Preferences</h3>
            {[
              { key: 'notifySubmitterOnSubmit', label: 'Notify submitter when request is submitted' },
              { key: 'notifyApproversOnAssign', label: 'Notify approver when task is assigned' },
              { key: 'notifyRequesterOnDecision', label: 'Notify employee after approval or rejection' },
              { key: 'notifyAdminsOnFailure', label: 'Notify admins/owners on failed workflow execution' }
            ].map((item) => (
              <label key={item.key} className="flex items-center gap-2.5 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={state.notifications?.[item.key] !== false}
                  onChange={(e) =>
                    setState((prev) => ({
                      ...prev,
                      notifications: { ...prev.notifications, [item.key]: e.target.checked }
                    }))
                  }
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-600" /> Published Version History
            </h3>
            <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
              {[...(workflow.versionHistory || [])]
                .sort((a, b) => b.version - a.version)
                .map((ver) => (
                  <div key={ver.version} className="py-2.5 text-xs flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        v{ver.version} · {ver.approvalStages?.length || 0} stage(s)
                      </p>
                      <p className="text-slate-500">
                        Published {formatDateTime(ver.publishedAt)}
                        {ver.publishedBy?.name ? ` by ${ver.publishedBy.name}` : ''}
                      </p>
                    </div>
                    {ver.version === workflow.version && (
                      <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        Current
                      </span>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Section 6: Visual Drag-and-Drop Builder */}
      {activeSection === 'visual' && (
        <Suspense
          fallback={
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Loading visual workflow builder...
            </div>
          }
        >
          <VisualWorkflowEditor
            workflow={workflow}
            basePayload={buildPayload()}
            members={members}
            onUpdated={onUpdated}
          />
        </Suspense>
      )}

      <ConfirmDialog
        open={confirmSwitchToLinear}
        title="Switch Active Mode to Linear Stages?"
        message="This workflow currently executes in Visual Graph mode. Publishing your linear stages will deactivate the published graph for new requests while preserving in-progress executions on their original snapshot."
        confirmLabel="Switch to Linear & Publish"
        loading={publishing}
        onConfirm={performPublishLinear}
        onCancel={() => setConfirmSwitchToLinear(false)}
      />

      {/* Preview Modal */}
      {previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Workflow Preview · {previewData.name}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewData(null)}
                className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs text-emerald-900">
              Configuration validated and ready to publish.
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Execution Flow
              </p>
              <ol className="space-y-2">
                {previewData.approvalStages.map((s, idx) => (
                  <li key={s.stageId} className="rounded-lg border border-slate-200 p-3 text-xs">
                    <p className="font-semibold text-slate-900">
                      {idx + 1}. {s.name}
                    </p>
                    <p className="text-slate-600">
                      Approver: {s.approver.type === 'reporting_manager' ? 'Reporting Manager' : `${s.approver.type} (${s.approver.value})`}
                    </p>
                    {s.condition?.enabled && (
                      <p className="text-indigo-700 mt-0.5">
                        Condition: When {s.condition.field} {s.condition.operator} {String(s.condition.value)}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
