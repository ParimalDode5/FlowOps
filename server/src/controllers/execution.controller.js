import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { listExecutions, getExecutionById } from '../services/execution.service.js';

export const getExecutions = asyncHandler(async (req, res) => {
  const executions = await listExecutions({
    organizationId: req.organization._id,
    status: req.query.status,
    limit: req.query.limit
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow executions retrieved',
    data: { executions }
  });
});

export const getExecutionDetails = asyncHandler(async (req, res) => {
  const details = await getExecutionById({
    organizationId: req.organization._id,
    executionId: req.params.id
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workflow execution details retrieved',
    data: details
  });
});
