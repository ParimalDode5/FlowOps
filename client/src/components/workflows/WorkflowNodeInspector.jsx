import { Copy, Trash2, AlertCircle } from 'lucide-react';
import { CONDITION_FIELDS_BY_TYPE } from '../../utils/workflowGraphUtils';
import { formatLabel } from '../../utils/formatters';

export default function WorkflowNodeInspector({
  selectedNode,
  wfType,
  workflowConfig = {},
  activeMembers = [],
  nodeErrors = [],
  onUpdateNode,
  onDuplicateNode,
  onDeleteNode,
  onClearSelection
}) {
  if (!selectedNode) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
        <p className="text-xs font-semibold text-slate-700">No Node Selected</p>
        <p className="mt-1 text-xs text-slate-500">
          Click any node on the canvas to configure its label, conditions, approvers, SLA deadline, or terminal outcome.
        </p>
      </div>
    );
  }

  const cfg = selectedNode.data?.config || {};
  const condFields = CONDITION_FIELDS_BY_TYPE[wfType] || CONDITION_FIELDS_BY_TYPE.expense;
  const fieldErr = (fieldName) => nodeErrors.find((e) => e.field === fieldName)?.message || '';
  const generalErrors = nodeErrors.filter((e) => !e.field);

  const eligibleMembers = activeMembers.filter((m) => {
    const hasCap = Array.isArray(m.capabilities) && m.capabilities.length > 0;
    const isApproverRole = ['owner', 'admin', 'hr', 'manager'].includes(m.role);
    if (!isApproverRole && !hasCap) return false;
    if ((wfType === 'expense' || wfType === 'purchase') && m.role === 'hr' && !workflowConfig?.allowHrApprover) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-4 text-xs">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div>
          <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
            {selectedNode.type}
          </span>
          <p className="mt-1 text-xs font-semibold text-slate-900 truncate">
            {selectedNode.data?.label || selectedNode.id}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onDuplicateNode}
            title="Duplicate node"
            aria-label="Duplicate node"
            className="rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDeleteNode}
            title="Delete node"
            aria-label="Delete node"
            className="rounded border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {generalErrors.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 space-y-1 text-rose-800">
          {generalErrors.map((err) => (
            <p key={err.id} className="flex items-start gap-1.5 text-[11px]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{err.message}</span>
            </p>
          ))}
        </div>
      )}

      <div>
        <label htmlFor="inspector-node-label" className="block font-medium text-slate-700">
          Node Label
        </label>
        <input
          id="inspector-node-label"
          value={selectedNode.data?.label || ''}
          onChange={(e) => {
            const nextLabel = e.target.value;
            if (selectedNode.type === 'approval') {
              onUpdateNode({ label: nextLabel, config: { stageName: nextLabel } });
            } else {
              onUpdateNode({ label: nextLabel });
            }
          }}
          className={`mt-1 block w-full rounded-lg border px-2.5 py-1.5 text-xs ${
            fieldErr('label') ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
          }`}
        />
        {fieldErr('label') && <p className="mt-1 text-[11px] text-rose-600">{fieldErr('label')}</p>}
      </div>

      {selectedNode.type === 'trigger' && (
        <>
          <div>
            <label htmlFor="inspector-trigger-event" className="block font-medium text-slate-700">
              Event Type
            </label>
            <select
              id="inspector-trigger-event"
              value={cfg.event || `${wfType}_submitted`}
              onChange={(e) => onUpdateNode({ config: { event: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="leave_submitted">leave_submitted</option>
              <option value="expense_submitted">expense_submitted</option>
              <option value="purchase_submitted">purchase_submitted</option>
            </select>
          </div>
          <div>
            <label htmlFor="inspector-trigger-desc" className="block font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="inspector-trigger-desc"
              rows={2}
              value={cfg.description || ''}
              onChange={(e) => onUpdateNode({ config: { description: e.target.value } })}
              placeholder="When does this workflow run?"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        </>
      )}

      {selectedNode.type === 'condition' && (
        <>
          <div>
            <label htmlFor="inspector-cond-field" className="block font-medium text-slate-700">
              Supported Field
            </label>
            <select
              id="inspector-cond-field"
              value={cfg.field || condFields[0].value}
              onChange={(e) => onUpdateNode({ config: { field: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              {condFields.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            {fieldErr('field') && <p className="mt-1 text-[11px] text-rose-600">{fieldErr('field')}</p>}
          </div>
          <div>
            <label htmlFor="inspector-cond-op" className="block font-medium text-slate-700">
              Operator
            </label>
            <select
              id="inspector-cond-op"
              value={cfg.operator || 'gte'}
              onChange={(e) => onUpdateNode({ config: { operator: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="gt">Greater than (&gt;)</option>
              <option value="gte">At least (&gt;=)</option>
              <option value="lt">Less than (&lt;)</option>
              <option value="lte">At most (&lt;=)</option>
              <option value="eq">Equals (=)</option>
              <option value="neq">Not equal (!=)</option>
            </select>
          </div>
          <div>
            <label htmlFor="inspector-cond-val" className="block font-medium text-slate-700">
              Comparison Value
            </label>
            <input
              id="inspector-cond-val"
              value={cfg.value ?? ''}
              onChange={(e) => onUpdateNode({ config: { value: e.target.value } })}
              className={`mt-1 block w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                fieldErr('value') ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
              }`}
            />
            {fieldErr('value') && <p className="mt-1 text-[11px] text-rose-600">{fieldErr('value')}</p>}
          </div>
          <div className="grid grid-cols-1 gap-2 pt-1 border-t border-slate-100">
            <div>
              <label className="block font-medium text-emerald-700">True Branch Label / Note</label>
              <input
                value={cfg.trueBranchDescription || ''}
                onChange={(e) => onUpdateNode({ config: { trueBranchDescription: e.target.value } })}
                placeholder="e.g. Requires Finance + Owner review"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block font-medium text-rose-700">False Branch Label / Note</label>
              <input
                value={cfg.falseBranchDescription || ''}
                onChange={(e) => onUpdateNode({ config: { falseBranchDescription: e.target.value } })}
                placeholder="e.g. Standard single-stage review"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>
        </>
      )}

      {selectedNode.type === 'approval' && (
        <>
          <div>
            <label htmlFor="inspector-stage-desc" className="block font-medium text-slate-700">
              Stage Description
            </label>
            <textarea
              id="inspector-stage-desc"
              rows={2}
              value={cfg.description || ''}
              onChange={(e) => onUpdateNode({ config: { description: e.target.value } })}
              placeholder="Guidance shown to the assigned approver"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div>
            <label htmlFor="inspector-approver-type" className="block font-medium text-slate-700">
              Approver Assignment Type
            </label>
            <select
              id="inspector-approver-type"
              value={cfg.approver?.type || 'reporting_manager'}
              onChange={(e) => {
                const t = e.target.value;
                const defaultVal =
                  t === 'reporting_manager'
                    ? 'manager'
                    : t === 'capability'
                    ? 'finance'
                    : t === 'role'
                    ? wfType === 'leave'
                      ? 'hr'
                      : 'owner'
                    : eligibleMembers[0]?.userId || '';
                onUpdateNode({ config: { approver: { type: t, value: defaultVal } } });
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="reporting_manager">Reporting Manager</option>
              <option value="role">Organization Role</option>
              <option value="capability">Operational Capability (Finance/Procurement)</option>
              <option value="user">Specific Organization Member</option>
            </select>
          </div>

          {cfg.approver?.type === 'role' && (
            <div>
              <label htmlFor="inspector-approver-role" className="block font-medium text-slate-700">
                Role
              </label>
              <select
                id="inspector-approver-role"
                value={cfg.approver?.value || 'owner'}
                onChange={(e) =>
                  onUpdateNode({ config: { approver: { type: 'role', value: e.target.value } } })
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="manager">Manager</option>
                {(wfType === 'leave' || workflowConfig?.allowHrApprover) && (
                  <option value="hr">HR</option>
                )}
                <option value="admin">Admin</option>
                <option value="owner">Owner</option>
              </select>
            </div>
          )}

          {cfg.approver?.type === 'capability' && (
            <div>
              <label htmlFor="inspector-approver-cap" className="block font-medium text-slate-700">
                Capability
              </label>
              <select
                id="inspector-approver-cap"
                value={cfg.approver?.value || 'finance'}
                onChange={(e) =>
                  onUpdateNode({
                    config: { approver: { type: 'capability', value: e.target.value } }
                  })
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="finance">Finance</option>
                <option value="procurement">Procurement</option>
              </select>
            </div>
          )}

          {cfg.approver?.type === 'user' && (
            <div>
              <label htmlFor="inspector-approver-user" className="block font-medium text-slate-700">
                Select Member
              </label>
              <select
                id="inspector-approver-user"
                value={cfg.approver?.value || ''}
                onChange={(e) =>
                  onUpdateNode({ config: { approver: { type: 'user', value: e.target.value } } })
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="">Choose active member...</option>
                {eligibleMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} ({formatLabel(m.role)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {fieldErr('approver') && (
            <p className="text-[11px] text-rose-600">{fieldErr('approver')}</p>
          )}

          <div>
            <label htmlFor="inspector-deadline" className="block font-medium text-slate-700">
              Deadline (hours)
            </label>
            <input
              id="inspector-deadline"
              type="number"
              min="1"
              max="720"
              value={cfg.deadlineHours ?? 48}
              onChange={(e) => onUpdateNode({ config: { deadlineHours: Number(e.target.value) } })}
              className={`mt-1 block w-full rounded-lg border px-2.5 py-1.5 text-xs ${
                fieldErr('deadlineHours') ? 'border-rose-400 bg-rose-50/40' : 'border-slate-300'
              }`}
            />
            {fieldErr('deadlineHours') && (
              <p className="mt-1 text-[11px] text-rose-600">{fieldErr('deadlineHours')}</p>
            )}
          </div>

          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={Boolean(cfg.requireComment)}
              onChange={(e) => onUpdateNode({ config: { requireComment: e.target.checked } })}
            />
            <span>Require approval comment</span>
          </label>

          <div>
            <label htmlFor="inspector-rejection-behavior" className="block font-medium text-slate-700">
              Rejection Handling
            </label>
            <select
              id="inspector-rejection-behavior"
              value={cfg.rejectionBehavior || 'reject_workflow'}
              onChange={(e) => onUpdateNode({ config: { rejectionBehavior: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="follow_rejected_edge">Follow Rejected Output Edge</option>
              <option value="reject_workflow">Terminate Workflow Immediately</option>
            </select>
          </div>
        </>
      )}

      {selectedNode.type === 'action' && (
        <>
          <div>
            <label htmlFor="inspector-action-type" className="block font-medium text-slate-700">
              Supported Action
            </label>
            <select
              id="inspector-action-type"
              value={cfg.actionType || 'create_notification'}
              onChange={(e) => onUpdateNode({ config: { actionType: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="create_notification">Create Notification</option>
              <option value="update_request_status">Update Request Status</option>
              <option value="assign_responsibility">Assign Operational Responsibility</option>
              <option value="mark_expense_ready_for_finance">Mark Expense Ready for Finance</option>
              <option value="mark_purchase_ready_for_procurement">
                Mark Purchase Ready for Procurement
              </option>
            </select>
          </div>
          {cfg.actionType === 'update_request_status' && (
            <div>
              <label className="block font-medium text-slate-700">Target Stage Status</label>
              <select
                value={cfg.targetStatus || 'under_review'}
                onChange={(e) => onUpdateNode({ config: { targetStatus: e.target.value } })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="submitted">submitted</option>
                <option value="under_review">under_review</option>
                <option value="in_review">in_review</option>
                <option value="pending_review">pending_review</option>
              </select>
            </div>
          )}
          {cfg.actionType === 'assign_responsibility' && (
            <div>
              <label className="block font-medium text-slate-700">Target Capability</label>
              <select
                value={cfg.targetCapability || 'finance'}
                onChange={(e) => onUpdateNode({ config: { targetCapability: e.target.value } })}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="finance">Finance</option>
                <option value="procurement">Procurement</option>
              </select>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700">Title / Label Note</label>
            <input
              value={cfg.title || ''}
              onChange={(e) => onUpdateNode({ config: { title: e.target.value } })}
              placeholder="Notification or action title"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700">Message / Note</label>
            <textarea
              rows={2}
              value={cfg.message || ''}
              onChange={(e) => onUpdateNode({ config: { message: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        </>
      )}

      {selectedNode.type === 'end' && (
        <>
          <div>
            <label htmlFor="inspector-end-outcome" className="block font-medium text-slate-700">
              Outcome Type
            </label>
            <select
              id="inspector-end-outcome"
              value={cfg.outcome || 'approved'}
              onChange={(e) => onUpdateNode({ config: { outcome: e.target.value } })}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            >
              <option value="approved">Approved / Completed</option>
              <option value="rejected">Rejected</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div>
            <label htmlFor="inspector-end-desc" className="block font-medium text-slate-700">
              Description
            </label>
            <textarea
              id="inspector-end-desc"
              rows={2}
              value={cfg.description || ''}
              onChange={(e) => onUpdateNode({ config: { description: e.target.value } })}
              placeholder="Completion outcome summary"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        </>
      )}

      <div className="pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={onClearSelection}
          className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
        >
          Clear Selection (Esc)
        </button>
      </div>
    </div>
  );
}
