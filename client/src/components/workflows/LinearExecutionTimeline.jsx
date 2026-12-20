import StatusBadge from '../ui/StatusBadge';
import { formatDateTime, formatLabel } from '../../utils/formatters';

function getStepState({ stage, index, stages, execution, matchingTask }) {
  if (matchingTask) {
    if (matchingTask.status === 'approved') return 'completed';
    if (matchingTask.status === 'rejected') return 'rejected';
    if (matchingTask.status === 'pending') return 'waiting';
    if (matchingTask.status === 'cancelled') return 'cancelled';
  }

  if (execution.status === 'failed' && execution.currentStepId === stage.stageId) {
    return 'failed';
  }

  const currentIdx = stages.findIndex((s) => s.stageId === execution.currentStepId);
  if (execution.status === 'completed') {
    return 'skipped';
  }

  if (currentIdx !== -1 && index < currentIdx) {
    return 'skipped';
  }

  if (execution.status === 'waiting_for_approval' && execution.currentStepId === stage.stageId) {
    return 'waiting';
  }

  return 'pending';
}

export default function LinearExecutionTimeline({ execution, tasks = [] }) {
  if (!execution) return null;

  const snapshot = execution.workflowSnapshot || {};
  const stages = [...(snapshot.approvalStages || [])].sort(
    (a, b) => (a.order || 0) - (b.order || 0)
  );
  const legacySteps = snapshot.steps || [];

  const taskByStage = new Map();
  for (const t of tasks || []) {
    if (t.stepId) taskByStage.set(t.stepId, t);
    if (t.stage) taskByStage.set(t.stage, t);
  }

  const decisionsByStage = new Map();
  for (const d of execution.approvalDecisions || []) {
    if (d.nodeId) decisionsByStage.set(d.nodeId, d);
  }

  if (stages.length === 0 && legacySteps.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        Linear execution ({execution.currentStepName || formatLabel(execution.status)}) captured under
        template v{snapshot.version || 1}.
      </div>
    );
  }

  const items =
    stages.length > 0
      ? stages.map((stage, idx) => {
          const matchingTask = taskByStage.get(stage.stageId);
          const decision = decisionsByStage.get(stage.stageId);
          const stepState = getStepState({ stage, index: idx, stages, execution, matchingTask });
          return {
            key: stage.stageId || `stage-${idx}`,
            title: stage.name,
            subtitle:
              stage.approver?.type === 'reporting_manager'
                ? 'Reporting Manager'
                : `${formatLabel(stage.approver?.type || 'role')}: ${formatLabel(
                    stage.approver?.value || ''
                  )}`,
            conditionText: stage.condition?.enabled
              ? `Condition: ${stage.condition.field} ${stage.condition.operator} ${String(
                  stage.condition.value
                )}`
              : null,
            stepState,
            actorName:
              matchingTask?.decidedBy?.name ||
              matchingTask?.assigneeId?.name ||
              decision?.actorName ||
              null,
            decidedAt: matchingTask?.decidedAt || decision?.decidedAt || null,
            comment: matchingTask?.decisionComment || decision?.comment || ''
          };
        })
      : legacySteps
          .filter((s) => s.nodeType === 'approval' || s.nodeType === 'completion')
          .map((s, idx) => {
            const matchingTask = taskByStage.get(s.stepId);
            return {
              key: s.stepId || `step-${idx}`,
              title: s.name,
              subtitle: formatLabel(s.nodeType),
              conditionText: null,
              stepState: matchingTask
                ? matchingTask.status === 'approved'
                  ? 'completed'
                  : matchingTask.status
                : execution.status === 'completed'
                ? 'completed'
                : 'pending',
              actorName: matchingTask?.decidedBy?.name || matchingTask?.assigneeId?.name || null,
              decidedAt: matchingTask?.decidedAt || null,
              comment: matchingTask?.decisionComment || ''
            };
          });

  const dotColor = {
    completed: 'bg-emerald-600',
    waiting: 'bg-amber-500',
    pending: 'bg-slate-300',
    rejected: 'bg-rose-600',
    failed: 'bg-rose-700',
    skipped: 'bg-slate-300',
    cancelled: 'bg-slate-400'
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>Sequential Snapshot (Linear v{snapshot.version || 1})</span>
        <span>Started {formatDateTime(execution.startedAt)}</span>
      </div>

      <ol className="relative border-l border-slate-200 ml-2 space-y-3">
        {items.map((item) => (
          <li key={item.key} className="pl-4 relative">
            <span
              className={`absolute -left-1.5 top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                dotColor[item.stepState] || 'bg-slate-400'
              }`}
            />
            <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{item.title}</span>
                <StatusBadge status={item.stepState === 'waiting' ? 'waiting_for_approval' : item.stepState} />
              </div>
              <p className="text-slate-600 mt-0.5">{item.subtitle}</p>
              {item.conditionText && (
                <p className="text-indigo-700 mt-0.5">{item.conditionText}</p>
              )}
              {item.actorName && (
                <p className="text-slate-500 mt-0.5">
                  Assignee / Actor: {item.actorName}
                  {item.decidedAt ? ` · ${formatDateTime(item.decidedAt)}` : ''}
                </p>
              )}
              {item.comment && (
                <p className="mt-1 rounded bg-white px-2 py-1 text-slate-700 border border-slate-100">
                  “{item.comment}”
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
