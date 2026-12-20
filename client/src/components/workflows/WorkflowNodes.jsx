import { memo, createContext, useContext } from 'react';
import { Handle, Position } from '@xyflow/react';

export const NodeDisplayContext = createContext({
  errorNodeIds: new Set(),
  memberNameByUserId: new Map()
});
import {
  PlayCircle,
  GitFork,
  UserCheck,
  Zap,
  Flag,
  Clock,
  AlertCircle,
  MessageSquare
} from 'lucide-react';
import { formatLabel } from '../../utils/formatters';

function NodeCardShell({
  selected,
  hasError,
  borderClass,
  icon: Icon,
  iconBgClass,
  badge,
  title,
  subtitle,
  children
}) {
  return (
    <div
      className={`min-w-[210px] max-w-[260px] rounded-xl border-2 bg-white px-3.5 py-3 shadow-sm transition-shadow ${
        hasError
          ? 'border-rose-500 ring-2 ring-rose-300'
          : selected
          ? 'border-indigo-600 ring-2 ring-indigo-400 shadow-md'
          : borderClass
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`inline-flex h-5 w-5 items-center justify-center rounded-md shrink-0 ${iconBgClass}`}>
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate">
            {badge}
          </span>
        </div>
        {hasError && (
          <span
            title="Node has validation errors"
            className="inline-flex items-center gap-0.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 shrink-0"
          >
            <AlertCircle className="h-3 w-3" /> Fix
          </span>
        )}
      </div>
      <p className="text-xs font-bold text-slate-900 truncate">{title}</p>
      {subtitle && <p className="text-[11px] text-slate-600 truncate mt-0.5">{subtitle}</p>}
      {children}
    </div>
  );
}

const TriggerNode = memo(function TriggerNode({ id, data, selected }) {
  const { errorNodeIds } = useContext(NodeDisplayContext);
  const cfg = data.config || {};
  return (
    <NodeCardShell
      selected={selected}
      hasError={Boolean(data.hasError || errorNodeIds.has(id))}
      borderClass="border-indigo-300"
      icon={PlayCircle}
      iconBgClass="bg-indigo-50 text-indigo-600"
      badge="Trigger"
      title={data.label || 'Trigger'}
      subtitle={cfg.event ? formatLabel(cfg.event) : 'Start Event'}
    >
      {cfg.description && (
        <p className="text-[10px] text-slate-400 truncate mt-1">{cfg.description}</p>
      )}
      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-indigo-600" />
    </NodeCardShell>
  );
});

const ConditionNode = memo(function ConditionNode({ id, data, selected }) {
  const { errorNodeIds } = useContext(NodeDisplayContext);
  const cfg = data.config || {};
  const summary = cfg.field
    ? `${cfg.field} ${cfg.operator || 'gte'} ${cfg.value ?? ''}`
    : 'Configure condition';
  return (
    <NodeCardShell
      selected={selected}
      hasError={Boolean(data.hasError || errorNodeIds.has(id))}
      borderClass="border-amber-400"
      icon={GitFork}
      iconBgClass="bg-amber-50 text-amber-700"
      badge="Condition"
      title={data.label || 'Condition'}
      subtitle={summary}
    >
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-slate-600" />
      <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] font-bold">
        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">TRUE</span>
        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">FALSE</span>
      </div>
      <Handle
        id="true"
        type="source"
        position={Position.Right}
        style={{ top: '38%' }}
        className="!w-3 !h-3 !bg-emerald-600"
      />
      <Handle
        id="false"
        type="source"
        position={Position.Right}
        style={{ top: '74%' }}
        className="!w-3 !h-3 !bg-rose-600"
      />
    </NodeCardShell>
  );
});

const ApprovalNode = memo(function ApprovalNode({ id, data, selected }) {
  const { errorNodeIds, memberNameByUserId } = useContext(NodeDisplayContext);
  const cfg = data.config || {};
  const ap = cfg.approver || {};
  const resolvedMember =
    ap.type === 'user' ? data.resolvedMemberName || memberNameByUserId.get(String(ap.value || '')) : '';
  const approverLabel =
    ap.type === 'reporting_manager'
      ? 'Reporting Manager'
      : ap.type === 'capability'
      ? `${formatLabel(ap.value)} Capability`
      : ap.type === 'role'
      ? `${formatLabel(ap.value)} Role`
      : ap.type === 'user'
      ? resolvedMember || 'Specific Member'
      : 'Assign approver';

  return (
    <NodeCardShell
      selected={selected}
      hasError={Boolean(data.hasError || errorNodeIds.has(id))}
      borderClass="border-blue-400"
      icon={UserCheck}
      iconBgClass="bg-blue-50 text-blue-700"
      badge="Approval"
      title={cfg.stageName || data.label || 'Approval'}
      subtitle={approverLabel}
    >
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-slate-600" />
      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
        {cfg.deadlineHours ? (
          <span className="inline-flex items-center gap-0.5">
            <Clock className="h-3 w-3" /> {cfg.deadlineHours}h SLA
          </span>
        ) : null}
        {cfg.requireComment && (
          <span className="inline-flex items-center gap-0.5 text-indigo-600 font-medium">
            <MessageSquare className="h-3 w-3" /> Note req.
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5 text-[10px] font-bold">
        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">Approved</span>
        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">Rejected</span>
      </div>
      <Handle
        id="approved"
        type="source"
        position={Position.Right}
        style={{ top: '38%' }}
        className="!w-3 !h-3 !bg-emerald-600"
      />
      <Handle
        id="rejected"
        type="source"
        position={Position.Right}
        style={{ top: '74%' }}
        className="!w-3 !h-3 !bg-rose-600"
      />
    </NodeCardShell>
  );
});

const ActionNode = memo(function ActionNode({ id, data, selected }) {
  const { errorNodeIds } = useContext(NodeDisplayContext);
  const cfg = data.config || {};
  return (
    <NodeCardShell
      selected={selected}
      hasError={Boolean(data.hasError || errorNodeIds.has(id))}
      borderClass="border-violet-400"
      icon={Zap}
      iconBgClass="bg-violet-50 text-violet-700"
      badge="Action"
      title={data.label || 'Action'}
      subtitle={cfg.actionType ? formatLabel(cfg.actionType) : 'Select action'}
    >
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-slate-600" />
      <Handle type="source" position={Position.Right} className="!w-3 !h-3 !bg-violet-600" />
    </NodeCardShell>
  );
});

const EndNode = memo(function EndNode({ id, data, selected }) {
  const { errorNodeIds } = useContext(NodeDisplayContext);
  const outcome = data.config?.outcome || 'approved';
  const borderClass =
    outcome === 'rejected'
      ? 'border-rose-400'
      : outcome === 'cancelled'
      ? 'border-slate-400'
      : 'border-emerald-400';
  const iconBgClass =
    outcome === 'rejected'
      ? 'bg-rose-50 text-rose-700'
      : outcome === 'cancelled'
      ? 'bg-slate-100 text-slate-600'
      : 'bg-emerald-50 text-emerald-700';

  return (
    <NodeCardShell
      selected={selected}
      hasError={Boolean(data.hasError || errorNodeIds.has(id))}
      borderClass={borderClass}
      icon={Flag}
      iconBgClass={iconBgClass}
      badge={`End · ${formatLabel(outcome)}`}
      title={data.label || formatLabel(outcome)}
      subtitle={data.config?.description || `Final status: ${formatLabel(outcome)}`}
    >
      <Handle type="target" position={Position.Left} className="!w-3 !h-3 !bg-slate-600" />
    </NodeCardShell>
  );
});

export const WORKFLOW_NODE_TYPES = {
  trigger: TriggerNode,
  condition: ConditionNode,
  approval: ApprovalNode,
  action: ActionNode,
  end: EndNode
};
