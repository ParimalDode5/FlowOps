import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { getAnalyticsOverview } from '../services/analytics.service.js';

export const getOverview = asyncHandler(async (req, res) => {
  const analytics = await getAnalyticsOverview(req.organization._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Analytics overview retrieved',
    data: analytics
  });
});
