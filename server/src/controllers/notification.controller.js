import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import {
  listUserNotifications,
  markNotificationRead,
  markAllNotificationsRead
} from '../services/notification.service.js';

export const getNotifications = asyncHandler(async (req, res) => {
  const unreadOnly = req.query.unreadOnly === 'true';
  const result = await listUserNotifications({
    organizationId: req.organization._id,
    userId: req.user._id,
    unreadOnly,
    limit: req.query.limit
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notifications retrieved',
    data: result
  });
});

export const readNotification = asyncHandler(async (req, res) => {
  const notification = await markNotificationRead({
    organizationId: req.organization._id,
    userId: req.user._id,
    notificationId: req.params.id
  });

  if (!notification) {
    throw new ApiError(404, 'Notification not found');
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Notification marked as read',
    data: { notification }
  });
});

export const readAllNotifications = asyncHandler(async (req, res) => {
  const result = await markAllNotificationsRead({
    organizationId: req.organization._id,
    userId: req.user._id
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'All notifications marked as read',
    data: result
  });
});
