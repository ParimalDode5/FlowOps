import Workflow from '../models/Workflow.js';
import WorkflowExecution from '../models/WorkflowExecution.js';
import ApiError from '../utils/ApiError.js';
import {
  hydrateWorkflowDefaults,
  LEAVE_WORKFLOW_STEPS,
  buildApprovalStagesFromLeaveMode,
  buildApprovalStagesFromThreshold
} from '../engine/workflowDefinitions.js';
import { validateWorkflowConfiguration } from '../engine/workflowValidation.js';
import { linearWorkflowToGraph, validateWorkflowGraph } from '../engine/graphWorkflowValidation.js';
import { recordActivity } from './activity.service.js';

function enrichWorkflowGraphFields(wf) {
  const hydrated = hydrateWorkflowDefaults(wf);
  const hasGraph = Array.isArray(wf?.graph?.nodes) && wf.graph.nodes.length > 0;
  return {
    ...hydrated,
    executionMode: wf?.executionMode || 'linear',
    graph: hasGraph ? wf.graph : { nodes: [], edges: [] },
    defaultGraph: linearWorkflowToGraph(hydrated)
  };
}

export function assertCanManageWorkflowType(role, workflowType) {
  if (role === 'owner') return;
  if (role === 'hr' && workflowType === 'leave') return;
  if (role === 'admin' && (workflowType === 'expense' || workflowType === 'purchase')) return;
  throw new ApiError(403, `Your role (${role}) is not authorized to configure ${workflowType} policies`);
}

export async function listWorkflows(organizationId) {
  const workflows = await Workflow.find({ organizationId })
    .populate('createdBy', 'name email')
    .populate('updatedBy', 'name email')
    .populate('publishedBy', 'name email')
    .sort({ workflowType: 1 })
    .lean();

  const statsAgg = await WorkflowExecution.aggregate([
    { $match: { organizationId } },
    {
      $group: {
        _id: { workflowId: '$workflowId', status: '$status' },
        count: { $sum: 1 }
      }
    }
  ]);

  const statsByWorkflow = {};
  for (const row of statsAgg) {
    const wfId = String(row._id.workflowId);
    if (!statsByWorkflow[wfId]) {
      statsByWorkflow[wfId] = { total: 0, completed: 0, waiting_for_approval: 0, rejected: 0, failed: 0 };
    }
    statsByWorkflow[wfId].total += row.count;
    statsByWorkflow[wfId][row._id.status] = (statsByWorkflow[wfId][row._id.status] || 0) + row.count;
  }

  return workflows.map((wf) => ({
    ...enrichWorkflowGraphFields(wf),
    stats: statsByWorkflow[String(wf._id)] || {
      total: 0,
      completed: 0,
      waiting_for_approval: 0,
      rejected: 0,
      failed: 0
    }
  }));
}

export async function getWorkflowById(organizationId, workflowId) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId })
    .populate('createdBy', 'name email')
    .populate('updatedBy', 'name email')
    .populate('publishedBy', 'name email')
    .populate('versionHistory.publishedBy', 'name email')
    .lean();

  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }

  const recentExecutions = await WorkflowExecution.find({ organizationId, workflowId: workflow._id })
    .populate('requesterId', 'name email')
    .populate('requestId', 'title requestType status')
    .sort({ startedAt: -1 })
    .limit(10)
    .lean();

  const statsRows = await WorkflowExecution.aggregate([
    { $match: { organizationId, workflowId: workflow._id } },
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);

  const stats = { total: 0, completed: 0, waiting_for_approval: 0, rejected: 0, failed: 0 };
  for (const row of statsRows) {
    stats.total += row.count;
    stats[row._id] = row.count;
  }

  return { workflow: enrichWorkflowGraphFields(workflow), stats, recentExecutions };
}

function mergeWorkflowCandidate(existingWorkflow, updates) {
  const hydrated = hydrateWorkflowDefaults(existingWorkflow);

  const nextConfig = {
    ...hydrated.config,
    ...(updates.config || {})
  };

  let nextStages = updates.approvalStages !== undefined ? updates.approvalStages : hydrated.approvalStages;

  // Backward compatibility: if an update supplies config.approvalMode or config.escalationThreshold
  // without explicitly passing approvalStages, keep stages in sync automatically.
  if (updates.approvalStages === undefined) {
    if (
      hydrated.workflowType === 'leave' &&
      updates.config?.approvalMode &&
      updates.config.approvalMode !== hydrated.config.approvalMode &&
      ['manager_only', 'manager_then_hr', 'hr_only'].includes(updates.config.approvalMode)
    ) {
      nextStages = buildApprovalStagesFromLeaveMode(updates.config.approvalMode);
    } else if (
      (hydrated.workflowType === 'expense' || hydrated.workflowType === 'purchase') &&
      updates.config?.escalationThreshold !== undefined &&
      Number(updates.config.escalationThreshold) !== Number(hydrated.config.escalationThreshold)
    ) {
      nextStages = buildApprovalStagesFromThreshold(
        hydrated.workflowType,
        updates.config.escalationThreshold
      );
    }
  }

  const nextExecutionMode =
    updates.executionMode ||
    existingWorkflow?.executionMode ||
    (updates.graph?.nodes?.length > 0 ? 'graph' : 'linear');

  const nextGraph =
    nextExecutionMode === 'linear' && updates.executionMode === 'linear'
      ? { nodes: [], edges: [] }
      : updates.graph !== undefined
      ? updates.graph
      : existingWorkflow?.graph || { nodes: [], edges: [] };

  return {
    name: updates.name !== undefined ? updates.name : hydrated.name,
    description: updates.description !== undefined ? updates.description : hydrated.description,
    isActive: updates.isActive !== undefined ? updates.isActive : hydrated.isActive,
    executionMode: nextExecutionMode,
    config: nextConfig,
    approvalStages: nextStages,
    graph: nextGraph,
    notifications: {
      ...hydrated.notifications,
      ...(updates.notifications || {})
    }
  };
}

async function validateCandidate({ organizationId, workflowType, candidate, strictForPublish }) {
  const isGraphMode = candidate.executionMode === 'graph';
  const validatedConfig = await validateWorkflowConfiguration({
    organizationId,
    workflowType,
    ...candidate,
    skipStageValidation: isGraphMode
  });

  let validatedGraph = { nodes: [], edges: [] };
  const preservedStages = validatedConfig.approvalStages;

  if (isGraphMode) {
    validatedGraph = await validateWorkflowGraph({
      organizationId,
      workflowType,
      graph: candidate.graph,
      config: validatedConfig.config,
      strictForPublish
    });
  }

  return {
    ...validatedConfig,
    executionMode: candidate.executionMode,
    approvalStages: preservedStages,
    graph: validatedGraph
  };
}

export async function saveWorkflowDraft({
  organizationId,
  workflowId,
  actorId,
  actorRole,
  updates
}) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId });
  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }
  assertCanManageWorkflowType(actorRole, workflow.workflowType);

  const base = workflow.draft?.hasDraft
    ? {
        ...hydrateWorkflowDefaults(workflow),
        name: workflow.draft.name,
        description: workflow.draft.description,
        isActive: workflow.draft.isActive,
        executionMode: workflow.draft.executionMode || workflow.executionMode || 'linear',
        config: workflow.draft.config,
        approvalStages: workflow.draft.approvalStages,
        graph: workflow.draft.graph || workflow.graph,
        notifications: workflow.draft.notifications
      }
    : workflow;

  const candidate = mergeWorkflowCandidate(base, updates);
  const validated = await validateCandidate({
    organizationId,
    workflowType: workflow.workflowType,
    candidate,
    strictForPublish: false
  });

  workflow.draft = {
    hasDraft: true,
    ...validated,
    updatedBy: actorId,
    updatedAt: new Date()
  };
  workflow.markModified('draft');
  await workflow.save();

  await recordActivity({
    organizationId,
    actorId,
    eventType: 'draft_saved',
    description: `Saved draft changes for "${workflow.name}" without affecting published v${workflow.version}.`,
    metadata: { workflowId: workflow._id, publishedVersion: workflow.version }
  });

  return enrichWorkflowGraphFields(workflow);
}

export async function discardWorkflowDraft({ organizationId, workflowId, actorId, actorRole }) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId });
  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }
  assertCanManageWorkflowType(actorRole, workflow.workflowType);

  workflow.draft = null;
  await workflow.save();

  await recordActivity({
    organizationId,
    actorId,
    eventType: 'workflow_updated',
    description: `Discarded pending draft for "${workflow.name}".`,
    metadata: { workflowId: workflow._id }
  });

  return enrichWorkflowGraphFields(workflow);
}

export async function previewWorkflowConfig({
  organizationId,
  workflowId,
  actorRole,
  updates
}) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId }).lean();
  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }
  assertCanManageWorkflowType(actorRole, workflow.workflowType);

  const candidate = mergeWorkflowCandidate(workflow, updates || {});
  const validated = await validateCandidate({
    organizationId,
    workflowType: workflow.workflowType,
    candidate,
    strictForPublish: true
  });

  return {
    valid: true,
    workflowType: workflow.workflowType,
    preview: validated
  };
}

export async function publishWorkflowConfig({
  organizationId,
  workflowId,
  actorId,
  actorRole,
  updates = {}
}) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId });
  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }
  assertCanManageWorkflowType(actorRole, workflow.workflowType);

  const hasUpdates = Object.keys(updates || {}).length > 0;
  const sourceBase = workflow.draft?.hasDraft
    ? {
        ...hydrateWorkflowDefaults(workflow),
        name: workflow.draft.name,
        description: workflow.draft.description,
        isActive: workflow.draft.isActive,
        executionMode: workflow.draft.executionMode || workflow.executionMode || 'linear',
        config: workflow.draft.config,
        approvalStages: workflow.draft.approvalStages,
        graph: workflow.draft.graph || workflow.graph,
        notifications: workflow.draft.notifications
      }
    : workflow;

  const candidate = mergeWorkflowCandidate(sourceBase, hasUpdates ? updates : {});
  const validated = await validateCandidate({
    organizationId,
    workflowType: workflow.workflowType,
    candidate,
    strictForPublish: true
  });

  const hydratedBefore = hydrateWorkflowDefaults(workflow);
  if (!Array.isArray(workflow.versionHistory) || workflow.versionHistory.length === 0) {
    workflow.versionHistory = hydratedBefore.versionHistory;
  }

  const nextVersion = (workflow.version || 1) + 1;
  const now = new Date();

  workflow.name = validated.name;
  workflow.description = validated.description;
  workflow.isActive = validated.isActive;
  workflow.executionMode = validated.executionMode;
  workflow.config = validated.config;
  workflow.approvalStages = validated.approvalStages;
  workflow.graph = validated.graph;
  workflow.notifications = validated.notifications;
  if (workflow.workflowType === 'leave') {
    workflow.steps = LEAVE_WORKFLOW_STEPS;
  }
  workflow.version = nextVersion;
  workflow.updatedBy = actorId;
  workflow.publishedBy = actorId;
  workflow.publishedAt = now;
  workflow.draft = null;

  workflow.versionHistory.push({
    version: nextVersion,
    name: validated.name,
    description: validated.description,
    isActive: validated.isActive,
    executionMode: validated.executionMode,
    config: validated.config,
    approvalStages: validated.approvalStages,
    graph: validated.graph,
    notifications: validated.notifications,
    publishedBy: actorId,
    publishedAt: now
  });

  workflow.markModified('config');
  workflow.markModified('graph');
  workflow.markModified('versionHistory');
  await workflow.save();

  await recordActivity({
    organizationId,
    actorId,
    eventType: 'workflow_published',
    description: `Published "${workflow.name}" configuration as version ${nextVersion}.`,
    metadata: {
      workflowId: workflow._id,
      version: nextVersion,
      executionMode: validated.executionMode,
      stageCount: validated.approvalStages.length
    }
  });

  return enrichWorkflowGraphFields(workflow);
}

export async function updateWorkflowConfig({
  organizationId,
  workflowId,
  actorId,
  actorRole = 'owner',
  updates
}) {
  return publishWorkflowConfig({ organizationId, workflowId, actorId, actorRole, updates });
}

export async function updateWorkflowStatus({
  organizationId,
  workflowId,
  actorId,
  actorRole = 'owner',
  isActive
}) {
  const workflow = await Workflow.findOne({ _id: workflowId, organizationId });
  if (!workflow) {
    throw new ApiError(404, 'Workflow template not found');
  }
  assertCanManageWorkflowType(actorRole, workflow.workflowType);

  workflow.isActive = isActive;
  workflow.updatedBy = actorId;
  await workflow.save();

  await recordActivity({
    organizationId,
    actorId,
    eventType: isActive ? 'workflow_updated' : 'workflow_deactivated',
    description: `${isActive ? 'Activated' : 'Deactivated'} "${workflow.name}" workflow.`,
    metadata: { workflowId: workflow._id, isActive }
  });

  return hydrateWorkflowDefaults(workflow);
}

/**
 * Repeatable, non-destructive migration helper that enriches legacy organization workflows
 * with default categories, leave types, approvalStages, and versionHistory without overwriting customizations.
 */
export async function migrateOrganizationWorkflows(
  organizationId,
  actorId,
  { dryRun = false } = {}
) {
  const workflows = await Workflow.find({ organizationId });
  let migratedCount = 0;
  const changes = [];

  for (const wf of workflows) {
    const hydrated = hydrateWorkflowDefaults(wf);
    const fieldsToUpdate = [];

    if (!wf.approvalStages || wf.approvalStages.length === 0) {
      fieldsToUpdate.push('approvalStages');
      if (!dryRun) {
        wf.approvalStages = hydrated.approvalStages;
      }
    }
    if (!wf.versionHistory || wf.versionHistory.length === 0) {
      fieldsToUpdate.push('versionHistory');
      if (!dryRun) {
        wf.versionHistory = hydrated.versionHistory;
      }
    }
    if (!wf.notifications) {
      fieldsToUpdate.push('notifications');
      if (!dryRun) {
        wf.notifications = hydrated.notifications;
      }
    }
    if (
      (wf.workflowType === 'leave' && !wf.config?.leaveTypes) ||
      (wf.workflowType === 'expense' && !wf.config?.expenseCategories) ||
      (wf.workflowType === 'purchase' && !wf.config?.purchaseCategories)
    ) {
      fieldsToUpdate.push('config');
      if (!dryRun) {
        wf.config = hydrated.config;
        wf.markModified('config');
      }
    }

    if (fieldsToUpdate.length > 0) {
      changes.push({
        workflowId: String(wf._id),
        workflowType: wf.workflowType,
        name: wf.name,
        version: wf.version,
        fieldsToUpdate,
        proposedCounts: {
          approvalStages: hydrated.approvalStages?.length || 0,
          versionHistory: hydrated.versionHistory?.length || 0
        }
      });

      if (!dryRun) {
        wf.updatedBy = wf.updatedBy || actorId;
        await wf.save();
        migratedCount += 1;
      }
    }
  }

  return {
    dryRun: Boolean(dryRun),
    migratedCount,
    wouldMigrateCount: changes.length,
    changes
  };
}
