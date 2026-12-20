export const CONDITION_FIELDS_BY_TYPE = {
  leave: [
    { value: 'totalDays', label: 'Leave Duration (days)', numeric: true },
    { value: 'leaveType', label: 'Leave Type (key)', numeric: false }
  ],
  expense: [
    { value: 'amount', label: 'Expense Amount', numeric: true },
    { value: 'expenseCategory', label: 'Expense Category (key)', numeric: false }
  ],
  purchase: [
    { value: 'estimatedCost', label: 'Estimated Cost', numeric: true },
    { value: 'purchaseCategory', label: 'Purchase Category (key)', numeric: false },
    { value: 'category', label: 'Category (legacy key)', numeric: false }
  ]
};

export const NODE_LIBRARY_GROUPS = [
  {
    id: 'triggers',
    label: 'Triggers',
    items: [
      {
        presetId: 'trigger_leave',
        type: 'trigger',
        label: 'Leave Submitted',
        desc: 'Starts when an employee submits a leave request',
        defaultConfig: { event: 'leave_submitted', description: 'Triggered on leave submission' }
      },
      {
        presetId: 'trigger_expense',
        type: 'trigger',
        label: 'Expense Submitted',
        desc: 'Starts when an expense reimbursement is submitted',
        defaultConfig: { event: 'expense_submitted', description: 'Triggered on expense submission' }
      },
      {
        presetId: 'trigger_purchase',
        type: 'trigger',
        label: 'Purchase Submitted',
        desc: 'Starts when a purchase requisition is submitted',
        defaultConfig: { event: 'purchase_submitted', description: 'Triggered on purchase submission' }
      }
    ]
  },
  {
    id: 'logic',
    label: 'Logic',
    items: [
      {
        presetId: 'logic_condition',
        type: 'condition',
        label: 'Condition',
        desc: 'Deterministic True / False branch rule',
        defaultConfig: null
      }
    ]
  },
  {
    id: 'approval',
    label: 'Approval',
    items: [
      {
        presetId: 'approval_reporting_manager',
        type: 'approval',
        label: 'Reporting Manager Approval',
        desc: "Routes to requester's reporting manager",
        defaultConfig: {
          stageName: 'Reporting Manager Approval',
          description: 'Team manager reviews request justification',
          approver: { type: 'reporting_manager', value: 'manager' },
          deadlineHours: 48,
          requireComment: false,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_hr',
        type: 'approval',
        label: 'HR Approval',
        desc: 'Assigns to organization HR role',
        defaultConfig: {
          stageName: 'HR Approval',
          description: 'HR policy and eligibility verification',
          approver: { type: 'role', value: 'hr' },
          deadlineHours: 48,
          requireComment: false,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_finance',
        type: 'approval',
        label: 'Finance Approval',
        desc: 'Assigns to Finance capability holder',
        defaultConfig: {
          stageName: 'Finance Approval',
          description: 'Finance compliance and budget verification',
          approver: { type: 'capability', value: 'finance' },
          deadlineHours: 48,
          requireComment: true,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_procurement',
        type: 'approval',
        label: 'Procurement Approval',
        desc: 'Assigns to Procurement capability holder',
        defaultConfig: {
          stageName: 'Procurement Approval',
          description: 'Vendor and procurement specification check',
          approver: { type: 'capability', value: 'procurement' },
          deadlineHours: 48,
          requireComment: false,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_admin',
        type: 'approval',
        label: 'Admin Approval',
        desc: 'Assigns to workspace Administrator',
        defaultConfig: {
          stageName: 'Admin Approval',
          description: 'Operational administrator sign-off',
          approver: { type: 'role', value: 'admin' },
          deadlineHours: 48,
          requireComment: false,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_owner',
        type: 'approval',
        label: 'Owner Approval',
        desc: 'Escalates to workspace Owner',
        defaultConfig: {
          stageName: 'Owner Approval',
          description: 'Executive threshold sign-off',
          approver: { type: 'role', value: 'owner' },
          deadlineHours: 72,
          requireComment: true,
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        presetId: 'approval_member',
        type: 'approval',
        label: 'Specific Member Approval',
        desc: 'Assigns to a chosen active member',
        defaultConfig: {
          stageName: 'Member Approval',
          description: 'Specific member review',
          approver: { type: 'user', value: '' },
          deadlineHours: 48,
          requireComment: false,
          rejectionBehavior: 'follow_rejected_edge'
        }
      }
    ]
  },
  {
    id: 'actions',
    label: 'Actions',
    items: [
      {
        presetId: 'action_notification',
        type: 'action',
        label: 'Create Notification',
        desc: 'Send an in-app notification update',
        defaultConfig: {
          actionType: 'create_notification',
          title: 'Workflow update',
          message: 'Your request moved to the next workflow step.'
        }
      },
      {
        presetId: 'action_status',
        type: 'action',
        label: 'Update Request Status',
        desc: 'Transition request stage label safely',
        defaultConfig: {
          actionType: 'update_request_status',
          targetStatus: 'under_review',
          message: 'Moved into review stage.'
        }
      },
      {
        presetId: 'action_assign',
        type: 'action',
        label: 'Assign Operational Responsibility',
        desc: 'Notify Finance or Procurement owner/queue',
        defaultConfig: {
          actionType: 'assign_responsibility',
          targetCapability: 'finance',
          title: 'Operational action assigned',
          message: 'Assigned for operational follow-up.'
        }
      },
      {
        presetId: 'action_finance_ready',
        type: 'action',
        label: 'Mark Expense Ready for Finance',
        desc: 'Queue approved expense for reimbursement',
        defaultConfig: {
          actionType: 'mark_expense_ready_for_finance',
          title: 'Ready for Finance reimbursement',
          message: 'Expense queued for Finance review and payout.'
        }
      },
      {
        presetId: 'action_procurement_ready',
        type: 'action',
        label: 'Mark Purchase Ready for Procurement',
        desc: 'Queue approved requisition for PO tracking',
        defaultConfig: {
          actionType: 'mark_purchase_ready_for_procurement',
          title: 'Ready for Procurement',
          message: 'Requisition queued for vendor quotes and PO.'
        }
      }
    ]
  },
  {
    id: 'terminals',
    label: 'Terminals',
    items: [
      {
        presetId: 'end_approved',
        type: 'end',
        label: 'Approved / Completed',
        desc: 'Finalizes workflow as approved',
        defaultConfig: { outcome: 'approved', description: 'Workflow completed successfully' }
      },
      {
        presetId: 'end_rejected',
        type: 'end',
        label: 'Rejected',
        desc: 'Terminates workflow as rejected',
        defaultConfig: { outcome: 'rejected', description: 'Request rejected' }
      },
      {
        presetId: 'end_cancelled',
        type: 'end',
        label: 'Cancelled',
        desc: 'Terminates workflow as cancelled',
        defaultConfig: { outcome: 'cancelled', description: 'Request cancelled' }
      }
    ]
  }
];

export function findPresetById(presetId) {
  for (const grp of NODE_LIBRARY_GROUPS) {
    const found = grp.items.find((i) => i.presetId === presetId);
    if (found) return found;
  }
  return null;
}

export function buildNodeDataFromPreset(presetOrType, wfType, activeMembers = []) {
  const preset =
    typeof presetOrType === 'string'
      ? findPresetById(presetOrType)
      : presetOrType;

  if (preset) {
    if (preset.type === 'condition') {
      const fields = CONDITION_FIELDS_BY_TYPE[wfType] || CONDITION_FIELDS_BY_TYPE.expense;
      const primary = fields[0];
      return {
        label: `Check ${primary.value}`,
        config: {
          field: primary.value,
          operator: primary.numeric ? 'gte' : 'eq',
          value: primary.numeric ? 10000 : 'sick',
          trueBranchDescription: 'Condition matched',
          falseBranchDescription: 'Condition not met'
        }
      };
    }

    const clonedConfig = JSON.parse(JSON.stringify(preset.defaultConfig || {}));
    if (preset.type === 'approval' && clonedConfig.approver?.type === 'user' && !clonedConfig.approver.value) {
      const candidate = activeMembers.find(
        (m) =>
          ['owner', 'admin', 'manager', 'hr'].includes(m.role) ||
          (Array.isArray(m.capabilities) && m.capabilities.length > 0)
      );
      if (candidate) {
        clonedConfig.approver.value = candidate.userId;
      }
    }
    return {
      label: preset.label,
      config: clonedConfig
    };
  }

  // Fallback by raw node type
  if (presetOrType === 'trigger') {
    return buildNodeDataFromPreset(`trigger_${wfType}`, wfType, activeMembers);
  }
  if (presetOrType === 'condition') {
    return buildNodeDataFromPreset('logic_condition', wfType, activeMembers);
  }
  if (presetOrType === 'approval') {
    return buildNodeDataFromPreset('approval_reporting_manager', wfType, activeMembers);
  }
  if (presetOrType === 'action') {
    return buildNodeDataFromPreset('action_notification', wfType, activeMembers);
  }
  return buildNodeDataFromPreset('end_approved', wfType, activeMembers);
}

export function toReactFlowNodes(graphNodes = []) {
  return graphNodes.map((n) => ({
    id: n.id,
    type: n.type,
    position: n.position || { x: 100, y: 150 },
    data: {
      label: n.label,
      config: n.config || {},
      metadata: n.metadata || {}
    }
  }));
}

export function toReactFlowEdges(graphEdges = []) {
  return graphEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle || undefined,
    label: e.label || '',
    animated: false,
    style: {
      stroke:
        e.sourceHandle === 'false' || e.sourceHandle === 'rejected'
          ? '#e11d48'
          : e.sourceHandle === 'true' || e.sourceHandle === 'approved'
          ? '#059669'
          : '#4f46e5',
      strokeWidth: 2
    }
  }));
}

export function fromReactFlowGraph(nodes, edges) {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.type,
      label: n.data?.label || n.type,
      position: { x: Math.round(n.position?.x || 0), y: Math.round(n.position?.y || 0) },
      config: n.data?.config || {},
      metadata: n.data?.metadata || {}
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle || null,
      label: e.label || '',
      metadata: {}
    }))
  };
}

/**
 * Deterministic left-to-right layout that preserves graph connections without external dependencies.
 */
export function autoArrangeGraph(nodes = [], edges = []) {
  if (nodes.length === 0) return nodes;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map(nodes.map((n) => [n.id, []]));
  const inDegree = new Map(nodes.map((n) => [n.id, 0]));

  for (const edge of edges) {
    if (nodeMap.has(edge.source) && nodeMap.has(edge.target)) {
      outgoing.get(edge.source).push(edge);
      inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
    }
  }

  // Topological longest-path layer assignment starting from trigger(s)
  const triggers = nodes.filter((n) => n.type === 'trigger');
  const roots = triggers.length > 0 ? triggers : nodes.filter((n) => (inDegree.get(n.id) || 0) === 0);

  const layer = new Map();
  const branchBias = new Map();
  const queue = [];

  for (const root of roots) {
    layer.set(root.id, 0);
    branchBias.set(root.id, 0);
    queue.push(root.id);
  }

  let guard = 0;
  while (queue.length > 0 && guard < nodes.length * 10) {
    guard += 1;
    const curId = queue.shift();
    const curLayer = layer.get(curId) ?? 0;
    const curBias = branchBias.get(curId) ?? 0;

    const outs = [...(outgoing.get(curId) || [])].sort((a, b) => {
      const rank = (h) => (h === 'true' || h === 'approved' ? 0 : h === 'false' || h === 'rejected' ? 2 : 1);
      return rank(a.sourceHandle) - rank(b.sourceHandle);
    });

    for (const edge of outs) {
      const nextLayer = curLayer + 1;
      const prevLayer = layer.get(edge.target);
      const isNegativeBranch = edge.sourceHandle === 'false' || edge.sourceHandle === 'rejected';
      const nextBias = curBias + (isNegativeBranch ? 1 : 0);

      if (prevLayer === undefined || nextLayer > prevLayer) {
        layer.set(edge.target, nextLayer);
        branchBias.set(edge.target, nextBias);
        queue.push(edge.target);
      }
    }
  }

  // Group into columns
  const columns = new Map();
  const unreached = [];
  for (const n of nodes) {
    if (layer.has(n.id)) {
      const col = layer.get(n.id);
      if (!columns.has(col)) columns.set(col, []);
      columns.get(col).push(n);
    } else {
      unreached.push(n);
    }
  }

  const X_START = 80;
  const X_GAP = 320;
  const Y_START = 100;
  const Y_GAP = 185;

  const positioned = new Map();
  const sortedCols = [...columns.keys()].sort((a, b) => a - b);

  for (const col of sortedCols) {
    const colNodes = columns.get(col).sort((a, b) => {
      const ba = branchBias.get(a.id) ?? 0;
      const bb = branchBias.get(b.id) ?? 0;
      if (ba !== bb) return ba - bb;
      // Keep approved end nodes above rejected/cancelled end nodes
      const outcomeRank = (node) => {
        if (node.type !== 'end') return 0;
        if (node.data?.config?.outcome === 'rejected') return 2;
        if (node.data?.config?.outcome === 'cancelled') return 3;
        return 1;
      };
      const ra = outcomeRank(a);
      const rb = outcomeRank(b);
      if (ra !== rb) return ra - rb;
      return (a.position?.y || 0) - (b.position?.y || 0);
    });

    colNodes.forEach((n, rowIdx) => {
      positioned.set(n.id, {
        x: X_START + col * X_GAP,
        y: Y_START + rowIdx * Y_GAP
      });
    });
  }

  unreached.forEach((n, idx) => {
    positioned.set(n.id, {
      x: X_START + (idx % 4) * X_GAP,
      y: Y_START + 3 * Y_GAP + Math.floor(idx / 4) * Y_GAP
    });
  });

  return nodes.map((n) => ({
    ...n,
    position: positioned.get(n.id) || n.position
  }));
}

/**
 * Performs comprehensive client-side graph & node configuration diagnostics.
 * Returns { valid, errors: [{ id, nodeId, field?, message }], errorsByNodeId: Map }.
 */
export function validateGraphClientSide(
  nodes = [],
  edges = [],
  wfType = 'expense',
  workflowConfig = {},
  members = []
) {
  const errors = [];
  const pushError = (nodeId, message, field = null) => {
    errors.push({
      id: `err_${errors.length + 1}_${nodeId || 'graph'}`,
      nodeId: nodeId || null,
      field,
      message
    });
  };

  if (nodes.length === 0) {
    pushError(null, 'Workflow graph must contain at least a Trigger node and an End node.');
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map(nodes.map((n) => [n.id, []]));
  const incoming = new Map(nodes.map((n) => [n.id, []]));

  for (const e of edges) {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) {
      pushError(e.source || null, `Connection "${e.id}" references a missing node.`);
      continue;
    }
    if (e.source === e.target) {
      pushError(e.source, `Self-loop connection on "${nodeMap.get(e.source)?.data?.label || e.source}" is not allowed.`);
      continue;
    }
    outgoing.get(e.source).push(e);
    incoming.get(e.target).push(e);
  }

  // Trigger checks
  const triggers = nodes.filter((n) => n.type === 'trigger');
  if (triggers.length === 0) {
    pushError(null, 'Workflow graph must contain exactly one Trigger node.');
  } else if (triggers.length > 1) {
    triggers.slice(1).forEach((t) => {
      pushError(t.id, `Duplicate Trigger node "${t.data?.label || t.id}". Keep only one Trigger at the start.`);
    });
  }

  const primaryTrigger = triggers[0] || null;
  if (primaryTrigger && (incoming.get(primaryTrigger.id) || []).length > 0) {
    pushError(primaryTrigger.id, `Trigger node "${primaryTrigger.data?.label || 'Trigger'}" cannot have incoming connections.`);
  }

  // End node checks
  const endNodes = nodes.filter((n) => n.type === 'end');
  if (endNodes.length === 0) {
    pushError(null, 'Workflow graph must contain at least one End (terminal) node.');
  }
  for (const endNode of endNodes) {
    if ((outgoing.get(endNode.id) || []).length > 0) {
      pushError(endNode.id, `End node "${endNode.data?.label || 'End'}" cannot have outgoing connections.`);
    }
  }

  // Reachability from Trigger
  const reachable = new Set();
  if (primaryTrigger) {
    reachable.add(primaryTrigger.id);
    const q = [primaryTrigger.id];
    while (q.length > 0) {
      const cur = q.shift();
      for (const edge of outgoing.get(cur) || []) {
        if (!reachable.has(edge.target)) {
          reachable.add(edge.target);
          q.push(edge.target);
        }
      }
    }
    for (const n of nodes) {
      if (!reachable.has(n.id)) {
        pushError(n.id, `Orphaned node "${n.data?.label || n.type}" is not reachable from the Trigger.`);
      }
    }
  }

  // Cycle detection
  const color = new Map();
  const detectCycle = (nodeId) => {
    const c = color.get(nodeId) || 0;
    if (c === 1) return true;
    if (c === 2) return false;
    color.set(nodeId, 1);
    for (const e of outgoing.get(nodeId) || []) {
      if (detectCycle(e.target)) {
        pushError(nodeId, `Cycle detected involving "${nodeMap.get(nodeId)?.data?.label || nodeId}". Loops are not supported.`);
        return true;
      }
    }
    color.set(nodeId, 2);
    return false;
  };
  for (const n of nodes) {
    if ((color.get(n.id) || 0) === 0) detectCycle(n.id);
  }

  // Reverse reachability to End nodes
  const canTerminate = new Set(endNodes.map((n) => n.id));
  const revQ = [...canTerminate];
  while (revQ.length > 0) {
    const cur = revQ.shift();
    for (const e of incoming.get(cur) || []) {
      if (!canTerminate.has(e.source)) {
        canTerminate.add(e.source);
        revQ.push(e.source);
      }
    }
  }

  const allowedCondFields = new Set(
    (CONDITION_FIELDS_BY_TYPE[wfType] || CONDITION_FIELDS_BY_TYPE.expense).map((f) => f.value)
  );
  const numericFields = new Set(['amount', 'estimatedCost', 'totalDays']);
  const memberMap = new Map((members || []).map((m) => [String(m.userId), m]));

  for (const node of nodes) {
    const label = node.data?.label || node.type;
    const cfg = node.data?.config || {};
    const outs = outgoing.get(node.id) || [];

    if (!String(node.data?.label || '').trim()) {
      pushError(node.id, 'Node label is required.', 'label');
    }

    if (node.type !== 'end') {
      if (outs.length === 0) {
        pushError(node.id, `"${label}" has no outgoing connection.`);
      } else if (endNodes.length > 0 && !canTerminate.has(node.id)) {
        pushError(node.id, `"${label}" does not lead to any End node.`);
      }
    }

    if (node.type === 'condition') {
      if (!cfg.field || !allowedCondFields.has(cfg.field)) {
        pushError(node.id, `Condition "${label}" must select a supported ${wfType} field.`, 'field');
      } else if (numericFields.has(cfg.field)) {
        if (cfg.value === '' || cfg.value === null || cfg.value === undefined || Number.isNaN(Number(cfg.value))) {
          pushError(node.id, `Condition "${label}" requires a valid numeric comparison value.`, 'value');
        }
      } else if (!String(cfg.value || '').trim()) {
        pushError(node.id, `Condition "${label}" requires a comparison value.`, 'value');
      }

      const hasTrue = outs.some((e) => e.sourceHandle === 'true' || String(e.label || '').toLowerCase() === 'true');
      const hasFalse = outs.some((e) => e.sourceHandle === 'false' || String(e.label || '').toLowerCase() === 'false');
      if (!hasTrue || !hasFalse) {
        pushError(node.id, `Condition "${label}" must connect both True and False output paths.`);
      }
    }

    if (node.type === 'approval') {
      if (!String(cfg.stageName || label || '').trim()) {
        pushError(node.id, 'Approval node requires a stage name.', 'stageName');
      }
      const ap = cfg.approver || {};
      if (!['reporting_manager', 'role', 'capability', 'user'].includes(ap.type)) {
        pushError(node.id, `Approval "${label}" needs an approver assignment type.`, 'approver');
      } else if (ap.type === 'role') {
        if ((wfType === 'expense' || wfType === 'purchase') && ap.value === 'hr' && !workflowConfig?.allowHrApprover) {
          pushError(node.id, `HR approval is disabled on ${wfType} policy unless "Allow HR Approvers" is enabled.`, 'approver');
        }
      } else if (ap.type === 'user') {
        const member = memberMap.get(String(ap.value || ''));
        if (!ap.value || !member || member.status !== 'active') {
          pushError(node.id, `Approval "${label}" must select an active organization member.`, 'approver');
        } else if (
          (wfType === 'expense' || wfType === 'purchase') &&
          member.role === 'hr' &&
          !workflowConfig?.allowHrApprover
        ) {
          pushError(node.id, `Selected HR member cannot approve ${wfType} unless HR approvers are permitted.`, 'approver');
        }
      }

      const deadline = Number(cfg.deadlineHours);
      if (cfg.deadlineHours !== undefined && cfg.deadlineHours !== null && cfg.deadlineHours !== '' && (Number.isNaN(deadline) || deadline < 1 || deadline > 720)) {
        pushError(node.id, `Approval "${label}" deadline must be between 1 and 720 hours.`, 'deadlineHours');
      }

      const hasApproved = outs.some(
        (e) => !e.sourceHandle || e.sourceHandle === 'approved' || e.sourceHandle === 'default'
      );
      if (!hasApproved) {
        pushError(node.id, `Approval "${label}" must have an outgoing Approved path.`);
      }
      if (cfg.rejectionBehavior === 'follow_rejected_edge') {
        const hasRejected = outs.some((e) => e.sourceHandle === 'rejected');
        if (!hasRejected) {
          pushError(node.id, `Approval "${label}" is set to follow a Rejected branch, so it needs a Rejected connection.`);
        }
      }
    }

    if (node.type === 'action') {
      if (!cfg.actionType) {
        pushError(node.id, `Action "${label}" must choose an action type.`, 'actionType');
      }
    }
  }

  const errorsByNodeId = new Map();
  for (const err of errors) {
    if (err.nodeId) {
      if (!errorsByNodeId.has(err.nodeId)) errorsByNodeId.set(err.nodeId, []);
      errorsByNodeId.get(err.nodeId).push(err);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    errorsByNodeId
  };
}
