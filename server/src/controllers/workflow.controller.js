import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listWorkflows,
  getWorkflowById,
  updateWorkflowConfig,
  updateWorkflowStatus,
  saveWorkflowDraft,
  discardWorkflowDraft,
  publishWorkflowConfig,
  previewWorkflowConfig,
  migrateOrganizationWorkflows
} from '../services/workflow.service.js';

export const getWorkflows = asyncHandler(async (req, res) => {
  const workflows = await listWorkflows(req.organization._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflows retrieved',
    data: { workflows }
  });
});

export const getWorkflowDetails = asyncHandler(async (req, res) => {
  const details = await getWorkflowById(req.organization._id, req.params.id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow details retrieved',
    data: details
  });
});

export const updateWorkflow = asyncHandler(async (req, res) => {
  const workflow = await updateWorkflowConfig({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow configuration published',
    data: { workflow }
  });
});

export const saveDraft = asyncHandler(async (req, res) => {
  const workflow = await saveWorkflowDraft({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow draft saved',
    data: { workflow }
  });
});

export const discardDraft = asyncHandler(async (req, res) => {
  const workflow = await discardWorkflowDraft({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorId: req.user._id,
    actorRole: req.membership.role
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow draft discarded',
    data: { workflow }
  });
});

export const publishWorkflow = asyncHandler(async (req, res) => {
  const workflow = await publishWorkflowConfig({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: `Workflow published as version ${workflow.version}`,
    data: { workflow }
  });
});

export const previewWorkflow = asyncHandler(async (req, res) => {
  const result = await previewWorkflowConfig({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorRole: req.membership.role,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow preview validated',
    data: result
  });
});

export const toggleWorkflowStatus = asyncHandler(async (req, res) => {
  const workflow = await updateWorkflowStatus({
    organizationId: req.organization._id,
    workflowId: req.params.id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    isActive: req.body.isActive
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: `Workflow ${workflow.isActive ? 'activated' : 'deactivated'}`,
    data: { workflow }
  });
});

export const migrateWorkflows = asyncHandler(async (req, res) => {
  const dryRun =
    String(req.query.dryRun || '').toLowerCase() === 'true' || Boolean(req.body?.dryRun);
  const result = await migrateOrganizationWorkflows(req.organization._id, req.user._id, {
    dryRun
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: dryRun ? 'Workflow migration dry run completed' : 'Workflow migration completed',
    data: result
  });
});
