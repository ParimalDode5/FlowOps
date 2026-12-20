import { useMemo } from 'react';
import { ReactFlow, Background, Controls, Handle, Position } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CheckCircle2, Clock, XCircle, AlertTriangle, Circle } from 'lucide-react';
import { formatDateTime, formatLabel } from '../../utils/formatters';

function MonitorNode({ data }) {
  const state = data.monitorState || 'unvisited';
  const styleMap = {
    completed: 'border-emerald-500 bg-emerald-50/80 text-emerald-950',
    active: 'border-amber-500 bg-amber-50 ring-2 ring-amber-300 text-amber-950',
    failed: 'border-rose-600 bg-rose-50 text-rose-950',
    rejected: 'border-rose-500 bg-rose-50 text-rose-950',
    unvisited: 'border-slate-200 bg-white text-slate-500 opacity-85'
  };

  const StateIcon =
    state === 'completed'
      ? CheckCircle2
      : state === 'active'
      ? Clock
      : state === 'failed'
      ? AlertTriangle
      : state === 'rejected'
      ? XCircle
      : Circle;

  const stateLabel = state === 'active' ? 'Pending' : state === 'unvisited' ? 'Not Visited' : formatLabel(state);

  return (
    <div className={`min-w-[195px] max-w-[240px] rounded-xl border-2 px-3 py-2.5 shadow-sm ${styleMap[state]}`}>
      <Handle type="target" position={Position.Left} className="!w-2.5 !h-2.5 !bg-slate-400" />
      <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider">
        <span>{data.nodeType}</span>
        <span className="inline-flex items-center gap-1">
          <StateIcon className="h-3 w-3" />
          {stateLabel}
        </span>
      </div>
      <p className="text-xs font-bold mt-0.5 truncate">{data.label}</p>
      {data.detail && <p className="text-[11px] mt-0.5 truncate">{data.detail}</p>}
      {data.timestamp && (
        <p className="text-[10px] opacity-75 mt-1">{formatDateTime(data.timestamp)}</p>
      )}
      <Handle type="source" position={Position.Right} className="!w-2.5 !h-2.5 !bg-slate-400" />
    </div>
  );
}

const MONITOR_NODE_TYPES = {
  trigger: MonitorNode,
  condition: MonitorNode,
  approval: MonitorNode,
  action: MonitorNode,
  end: MonitorNode
};

export default function ExecutionGraphViewer({ execution }) {
  const graph = execution?.workflowSnapshot?.graph;

  const { rfNodes, rfEdges } = useMemo(() => {
    if (!graph?.nodes?.length) return { rfNodes: [], rfEdges: [] };

    const completedMap = new Map((execution.completedNodes || []).map((c) => [c.nodeId, c]));
    const failedMap = new Map((execution.failedNodes || []).map((f) => [f.nodeId, f]));
    const branchMap = new Map((execution.selectedBranches || []).map((b) => [b.conditionNodeId, b]));
    const decisionMap = new Map((execution.approvalDecisions || []).map((d) => [d.nodeId, d]));

    const builtNodes = graph.nodes.map((n) => {
      const comp = completedMap.get(n.id);
      const fail = failedMap.get(n.id);
      const branch = branchMap.get(n.id);
      const dec = decisionMap.get(n.id);

      let monitorState = 'unvisited';
      let detail = '';
      let timestamp = null;

      if (fail) {
        monitorState = 'failed';
        detail = fail.error;
        timestamp = fail.timestamp;
      } else if (comp) {
        monitorState = comp.status === 'rejected' ? 'rejected' : 'completed';
        timestamp = comp.timestamp || dec?.decidedAt || null;
        if (branch) {
          detail = `Branch: ${branch.branch.toUpperCase()}`;
        } else if (dec) {
          detail = `${dec.actorName} (${dec.decision})`;
        } else if (comp.actorName) {
          detail = `${comp.actorName} (${comp.outcome || 'done'})`;
        } else {
          detail = comp.outcome || '';
        }
      } else if (execution.currentNodeId === n.id && execution.status === 'waiting_for_approval') {
        monitorState = 'active';
        detail = 'Pending approval decision';
      }

      return {
        id: n.id,
        type: n.type,
        position: n.position || { x: 0, y: 0 },
        draggable: false,
        data: {
          label: n.label,
          nodeType: n.type,
          monitorState,
          detail,
          timestamp
        }
      };
    });

    const builtEdges = (graph.edges || []).map((e) => {
      const sourceCompleted = completedMap.has(e.source);
      const targetReached =
        completedMap.has(e.target) ||
        failedMap.has(e.target) ||
        execution.currentNodeId === e.target;
      const isActivePath = sourceCompleted && targetReached;

      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: e.label || '',
        animated: isActivePath && execution.status === 'waiting_for_approval',
        style: {
          stroke: isActivePath
            ? e.sourceHandle === 'rejected' || e.sourceHandle === 'false'
              ? '#e11d48'
              : '#059669'
            : '#94a3b8',
          strokeWidth: isActivePath ? 2.5 : 1.5
        }
      };
    });

    return { rfNodes: builtNodes, rfEdges: builtEdges };
  }, [execution, graph]);

  if (!graph?.nodes?.length) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Completed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Active / Pending
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Failed / Rejected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300" /> Not Visited
          </span>
        </div>
        <span>Snapshot v{execution.workflowSnapshot?.version || 1}</span>
      </div>

      <div className="h-80 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={MONITOR_NODE_TYPES}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
        >
          <Background gap={16} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      {(execution.selectedBranches?.length > 0 ||
        execution.approvalDecisions?.length > 0 ||
        execution.failedNodes?.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {execution.selectedBranches?.length > 0 && (
            <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
              <p className="font-semibold text-slate-800">Evaluated Condition Branches</p>
              {execution.selectedBranches.map((b, i) => (
                <p key={i} className="text-slate-600">
                  {b.label}: <strong className="uppercase">{b.branch}</strong> (value:{' '}
                  {String(b.evaluatedValue)}) · {formatDateTime(b.timestamp)}
                </p>
              ))}
            </div>
          )}
          {execution.approvalDecisions?.length > 0 && (
            <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
              <p className="font-semibold text-slate-800">Approval Decisions</p>
              {execution.approvalDecisions.map((d, i) => (
                <p key={i} className="text-slate-600">
                  {d.stageName}: <strong className="uppercase">{d.decision}</strong> by {d.actorName}{' '}
                  ({formatDateTime(d.decidedAt)})
                </p>
              ))}
            </div>
          )}
          {execution.failedNodes?.length > 0 && (
            <div className="sm:col-span-2 rounded-lg border border-rose-200 bg-rose-50/70 p-3 space-y-1">
              <p className="font-semibold text-rose-800">Failed Execution Nodes</p>
              {execution.failedNodes.map((f, i) => (
                <p key={i} className="text-rose-700">
                  {f.label || f.nodeId}: {f.error} ({formatDateTime(f.timestamp)})
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
