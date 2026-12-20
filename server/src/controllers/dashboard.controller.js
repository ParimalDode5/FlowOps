import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { getDashboardSummary } from '../services/dashboard.service.js';

export const getDashboard = asyncHandler(async (req, res) => {
  const summary = await getDashboardSummary({
    organizationId: req.organization._id,
    userId: req.user._id,
    role: req.membership.role,
    capabilities: req.membership.capabilities || []
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Dashboard data retrieved',
    data: summary
  });
});
