import mongoose from 'mongoose';
import Membership from '../models/Membership.js';
import ApiError from '../utils/ApiError.js';

export const GRAPH_NODE_TYPES = ['trigger', 'condition', 'approval', 'action', 'end'];
export const WHITELISTED_ACTIONS = [
  'create_notification',
  'update_request_status',
  'assign_responsibility',
  'mark_expense_ready_for_finance',
  'mark_purchase_ready_for_procurement'
];

const SUPPORTED_FIELDS_BY_TYPE = {
  leave: new Set(['leaveType', 'totalDays']),
  expense: new Set(['amount', 'expenseCategory']),
  purchase: new Set(['estimatedCost', 'category', 'purchaseCategory'])
};
const NUMERIC_FIELDS = new Set(['amount', 'estimatedCost', 'totalDays']);
const NUMERIC_OPERATORS = new Set(['gt', 'gte', 'lt', 'lte', 'eq', 'neq']);
const STRING_OPERATORS = new Set(['eq', 'neq']);
const APPROVER_ROLES = new Set(['manager', 'hr', 'admin', 'owner', 'finance', 'procurement']);
const APPROVER_CAPABILITIES = new Set(['finance', 'procurement']);

/**
 * Converts a linear stage-based workflow into a clean, connected React Flow compatible graph.
 */
export function linearWorkflowToGraph(workflow) {
  const wfType = workflow?.workflowType || 'expense';
  const triggerLabel =
    wfType === 'leave'
      ? 'Leave Submitted'
      : wfType === 'purchase'
      ? 'Purchase Request Submitted'
      : 'Expense Submitted';

  const triggerEvent =
    wfType === 'leave'
      ? 'leave_submitted'
      : wfType === 'purchase'
      ? 'purchase_submitted'
      : 'expense_submitted';

  const nodes = [
    {
      id: 'node_trigger',
      type: 'trigger',
      label: triggerLabel,
      position: { x: 80, y: 180 },
      config: { event: triggerEvent },
      metadata: {}
    }
  ];
  const edges = [];

  const stages = [...(workflow?.approvalStages || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const endApprovedId = 'node_end_approved';
  const endRejectedId = 'node_end_rejected';

  let cursorId = 'node_trigger';
  let cursorHandle = null;
  let x = 340;
  let pendingFalseEdge = null;

  for (let i = 0; i < stages.length; i += 1) {
    const stage = stages[i];
    const approvalId = `node_approval_${i + 1}`;
    const approvalNode = {
      id: approvalId,
      type: 'approval',
      label: stage.name || `Stage ${i + 1}`,
      position: { x: x + (stage.condition?.enabled ? 240 : 0), y: 180 },
      config: {
        stageName: stage.name || `Stage ${i + 1}`,
        description: '',
        approver: stage.approver || { type: 'reporting_manager', value: 'manager' },
        deadlineHours: 48,
        requireComment: false,
        rejectionBehavior: 'reject_workflow'
      },
      metadata: { stageId: stage.stageId }
    };

    if (stage.condition?.enabled && stage.condition?.field) {
      const condId = `node_cond_${i + 1}`;
      nodes.push({
        id: condId,
        type: 'condition',
        label: `Check ${stage.condition.field}`,
        position: { x, y: 180 },
        config: {
          field: stage.condition.field,
          operator: stage.condition.operator || 'gte',
          value: stage.condition.value ?? 0
        },
        metadata: {}
      });

      edges.push({
        id: `edge_${cursorId}_${condId}`,
        source: cursorId,
        target: condId,
        sourceHandle: cursorHandle,
        label: cursorHandle === 'approved' ? 'Approved' : '',
        metadata: {}
      });

      if (pendingFalseEdge) {
        pendingFalseEdge.target = condId;
        edges.push(pendingFalseEdge);
        pendingFalseEdge = null;
      }

      edges.push({
        id: `edge_${condId}_${approvalId}`,
        source: condId,
        target: approvalId,
        sourceHandle: 'true',
        label: 'True',
        metadata: {}
      });

      pendingFalseEdge = {
        id: `edge_${condId}_false`,
        source: condId,
        target: endApprovedId,
        sourceHandle: 'false',
        label: 'False',
        metadata: {}
      };

      nodes.push(approvalNode);
      x += 480;
    } else {
      nodes.push(approvalNode);
      edges.push({
        id: `edge_${cursorId}_${approvalId}`,
        source: cursorId,
        target: approvalId,
        sourceHandle: cursorHandle,
        label: cursorHandle === 'approved' ? 'Approved' : '',
        metadata: {}
      });

      if (pendingFalseEdge) {
        pendingFalseEdge.target = approvalId;
        edges.push(pendingFalseEdge);
        pendingFalseEdge = null;
      }

      x += 260;
    }

    edges.push({
      id: `edge_${approvalId}_rejected`,
      source: approvalId,
      target: endRejectedId,
      sourceHandle: 'rejected',
      label: 'Rejected',
      metadata: {}
    });

    cursorId = approvalId;
    cursorHandle = 'approved';
  }

  nodes.push(
    {
      id: endApprovedId,
      type: 'end',
      label: 'Approved / Completed',
      position: { x: x + 40, y: 120 },
      config: { outcome: 'approved' },
      metadata: {}
    },
    {
      id: endRejectedId,
      type: 'end',
      label: 'Rejected',
      position: { x: x + 40, y: 310 },
      config: { outcome: 'rejected' },
      metadata: {}
    }
  );

  edges.push({
    id: `edge_${cursorId}_${endApprovedId}`,
    source: cursorId,
    target: endApprovedId,
    sourceHandle: cursorHandle,
    label: cursorHandle === 'approved' ? 'Approved' : '',
    metadata: {}
  });

  if (pendingFalseEdge) {
    pendingFalseEdge.target = endApprovedId;
    edges.push(pendingFalseEdge);
  }

  return { nodes, edges };
}

/**
 * Validates graph topology, cycles, reachability, condition branches, action whitelists,
 * approver assignments, and termination paths before publishing.
 */
export async function validateWorkflowGraph({
  organizationId,
  workflowType,
  graph,
  config = {},
  strictForPublish = true
}) {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const edges = Array.isArray(graph?.edges) ? graph.edges : [];

  if (nodes.length === 0) {
    throw new ApiError(400, 'Workflow graph must contain at least a Trigger and End node');
  }

  const nodeMap = new Map();
  for (const rawNode of nodes) {
    const id = String(rawNode?.id || '').trim();
    if (!id) {
      throw new ApiError(400, 'Every graph node must have a unique ID');
    }
    if (nodeMap.has(id)) {
      throw new ApiError(400, `Duplicate graph node ID "${id}"`);
    }
    if (!GRAPH_NODE_TYPES.includes(rawNode.type)) {
      throw new ApiError(400, `Unsupported graph node type "${rawNode.type}"`);
    }
    nodeMap.set(id, {
      id,
      type: rawNode.type,
      label: String(rawNode.label || rawNode.type).trim().slice(0, 120),
      position: {
        x: Number(rawNode.position?.x || 0),
        y: Number(rawNode.position?.y || 0)
      },
      config: rawNode.config && typeof rawNode.config === 'object' ? rawNode.config : {},
      metadata: rawNode.metadata && typeof rawNode.metadata === 'object' ? rawNode.metadata : {}
    });
  }

  const edgeIds = new Set();
  const outgoing = new Map();
  const incoming = new Map();
  for (const id of nodeMap.keys()) {
    outgoing.set(id, []);
    incoming.set(id, []);
  }

  const normalizedEdges = [];
  for (const rawEdge of edges) {
    const id = String(rawEdge?.id || '').trim() || `edge_${rawEdge.source}_${rawEdge.target}_${normalizedEdges.length + 1}`;
    if (edgeIds.has(id)) {
      throw new ApiError(400, `Duplicate graph edge ID "${id}"`);
    }
    edgeIds.add(id);

    const source = String(rawEdge?.source || '').trim();
    const target = String(rawEdge?.target || '').trim();
    if (!nodeMap.has(source) || !nodeMap.has(target)) {
      throw new ApiError(400, `Edge "${id}" references a missing source or target node`);
    }
    if (source === target) {
      throw new ApiError(400, `Self-loop edge on node "${source}" is not allowed`);
    }

    const edge = {
      id,
      source,
      target,
      sourceHandle: rawEdge.sourceHandle ? String(rawEdge.sourceHandle).trim() : null,
      label: String(rawEdge.label || '').trim().slice(0, 60),
      metadata: rawEdge.metadata && typeof rawEdge.metadata === 'object' ? rawEdge.metadata : {}
    };

    normalizedEdges.push(edge);
    outgoing.get(source).push(edge);
    incoming.get(target).push(edge);
  }

  const triggers = [...nodeMap.values()].filter((n) => n.type === 'trigger');
  if (triggers.length !== 1) {
    throw new ApiError(400, 'Workflow graph must contain exactly one Trigger node');
  }
  const triggerNode = triggers[0];
  if (incoming.get(triggerNode.id).length > 0) {
    throw new ApiError(400, 'Trigger node cannot have incoming edges');
  }

  const endNodes = [...nodeMap.values()].filter((n) => n.type === 'end');
  if (endNodes.length === 0) {
    throw new ApiError(400, 'Workflow graph must contain at least one End node');
  }

  for (const endNode of endNodes) {
    if (outgoing.get(endNode.id).length > 0) {
      throw new ApiError(400, `End node "${endNode.label}" cannot have outgoing edges`);
    }
    const outcome = endNode.config?.outcome || 'approved';
    if (!['approved', 'rejected', 'cancelled'].includes(outcome)) {
      throw new ApiError(400, `End node "${endNode.label}" has an invalid outcome "${outcome}"`);
    }
  }

  // BFS reachability from Trigger -> prevents orphaned/disconnected nodes
  const reachable = new Set([triggerNode.id]);
  const queue = [triggerNode.id];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const edge of outgoing.get(cur) || []) {
      if (!reachable.has(edge.target)) {
        reachable.add(edge.target);
        queue.push(edge.target);
      }
    }
  }
  if (strictForPublish && reachable.size !== nodeMap.size) {
    const unreachable = [...nodeMap.values()]
      .filter((n) => !reachable.has(n.id))
      .map((n) => n.label || n.id);
    throw new ApiError(
      400,
      `All nodes must be connected from the Trigger node (unreachable: ${unreachable.join(', ')})`
    );
  }

  // Cycle detection via 3-color DFS
  const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const hasCycle = (nodeId) => {
    const state = color.get(nodeId) || 0;
    if (state === 1) return true;
    if (state === 2) return false;
    color.set(nodeId, 1);
    for (const edge of outgoing.get(nodeId) || []) {
      if (hasCycle(edge.target)) return true;
    }
    color.set(nodeId, 2);
    return false;
  };
  for (const nodeId of nodeMap.keys()) {
    if (hasCycle(nodeId)) {
      throw new ApiError(400, 'Workflow graph cannot contain cycles or loops');
    }
  }

  // Reverse reachability from End nodes -> guarantees every path can terminate
  const canTerminate = new Set(endNodes.map((n) => n.id));
  const revQueue = [...canTerminate];
  while (revQueue.length > 0) {
    const cur = revQueue.shift();
    for (const edge of incoming.get(cur) || []) {
      if (!canTerminate.has(edge.source)) {
        canTerminate.add(edge.source);
        revQueue.push(edge.source);
      }
    }
  }
  if (strictForPublish && !canTerminate.has(triggerNode.id)) {
    throw new ApiError(400, 'Workflow graph must have a valid path from Trigger to an End node');
  }

  const allowedFields = SUPPORTED_FIELDS_BY_TYPE[workflowType] || new Set();

  // Validate per-node configs and branching rules
  for (const node of nodeMap.values()) {
    const outEdges = outgoing.get(node.id) || [];

    if (strictForPublish && node.type !== 'end' && outEdges.length === 0) {
      throw new ApiError(400, `Node "${node.label}" has no outgoing connection`);
    }
    if (strictForPublish && !canTerminate.has(node.id)) {
      throw new ApiError(400, `Node "${node.label}" cannot reach any End node`);
    }

    if (node.type === 'condition') {
      const { field, operator, value } = node.config || {};
      if (!allowedFields.has(field)) {
        throw new ApiError(
          400,
          `Condition node "${node.label}" uses unsupported field "${field || ''}" for ${workflowType}`
        );
      }
      const isNumeric = NUMERIC_FIELDS.has(field);
      const validOps = isNumeric ? NUMERIC_OPERATORS : STRING_OPERATORS;
      if (!validOps.has(operator)) {
        throw new ApiError(400, `Condition node "${node.label}" has unsupported operator "${operator}"`);
      }
      if (isNumeric && (value === null || value === '' || Number.isNaN(Number(value)))) {
        throw new ApiError(400, `Condition node "${node.label}" requires a numeric threshold value`);
      }
      if (!isNumeric && !String(value || '').trim()) {
        throw new ApiError(400, `Condition node "${node.label}" requires a comparison value`);
      }

      if (strictForPublish) {
        const hasTrue = outEdges.some(
          (e) => e.sourceHandle === 'true' || e.label.toLowerCase() === 'true'
        );
        const hasFalse = outEdges.some(
          (e) => e.sourceHandle === 'false' || e.label.toLowerCase() === 'false'
        );
        if (!hasTrue || !hasFalse) {
          throw new ApiError(
            400,
            `Condition node "${node.label}" must have both explicit True and False outgoing paths`
          );
        }
      }
    }

    if (node.type === 'approval') {
      const approver = node.config?.approver || {};
      const approverType = approver.type;
      const approverValue = String(approver.value || '').trim();

      if (!['reporting_manager', 'role', 'capability', 'user'].includes(approverType)) {
        throw new ApiError(400, `Approval node "${node.label}" has an invalid approver type`);
      }

      if (approverType === 'capability' && !APPROVER_CAPABILITIES.has(approverValue)) {
        throw new ApiError(400, `Approval node "${node.label}" references invalid capability "${approverValue}"`);
      }

      if (approverType === 'role') {
        if (!APPROVER_ROLES.has(approverValue)) {
          throw new ApiError(400, `Approval node "${node.label}" references invalid role "${approverValue}"`);
        }
        if (
          (workflowType === 'expense' || workflowType === 'purchase') &&
          approverValue === 'hr' &&
          !config?.allowHrApprover
        ) {
          throw new ApiError(
            400,
            `HR role cannot be assigned to ${workflowType} approval node "${node.label}" unless explicitly permitted`
          );
        }
      }

      if (approverType === 'user') {
        if (!mongoose.Types.ObjectId.isValid(approverValue)) {
          throw new ApiError(400, `Approval node "${node.label}" has an invalid selected user ID`);
        }
        const member = await Membership.findOne({
          organizationId,
          userId: approverValue,
          status: 'active'
        })
          .populate('userId', 'isActive')
          .lean();

        if (!member || !member.userId?.isActive) {
          throw new ApiError(
            400,
            `Selected user in approval node "${node.label}" must be an active member of this organization`
          );
        }
        if (
          (workflowType === 'expense' || workflowType === 'purchase') &&
          member.role === 'hr' &&
          !config?.allowHrApprover
        ) {
          throw new ApiError(
            400,
            `HR member cannot be assigned to ${workflowType} approval node "${node.label}" unless permitted`
          );
        }
      }

      if (strictForPublish) {
        const hasApprovedPath = outEdges.some(
          (e) =>
            !e.sourceHandle ||
            e.sourceHandle === 'approved' ||
            e.sourceHandle === 'default' ||
            e.label.toLowerCase() === 'approved'
        );
        if (!hasApprovedPath) {
          throw new ApiError(
            400,
            `Approval node "${node.label}" must have an outgoing path for Approved decisions`
          );
        }
        if (node.config?.rejectionBehavior === 'follow_rejected_edge') {
          const hasRejectedEdge = outEdges.some(
            (e) => e.sourceHandle === 'rejected' || e.label.toLowerCase() === 'rejected'
          );
          if (!hasRejectedEdge) {
            throw new ApiError(
              400,
              `Approval node "${node.label}" is configured to follow a Rejected branch, so it requires a Rejected edge`
            );
          }
        }
      }
    }

    if (node.type === 'action') {
      const actionType = node.config?.actionType;
      if (!WHITELISTED_ACTIONS.includes(actionType)) {
        throw new ApiError(
          400,
          `Action node "${node.label}" uses unsupported action "${actionType || ''}"`
        );
      }
    }
  }

  return {
    nodes: [...nodeMap.values()],
    edges: normalizedEdges
  };
}
