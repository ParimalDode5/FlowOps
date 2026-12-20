import Notification from '../models/Notification.js';

export async function createNotification({
  organizationId,
  recipientId,
  type,
  title,
  message,
  relatedRequestId = null,
  relatedTaskId = null
}) {
  if (!recipientId) {
    return null;
  }

  return Notification.create({
    organizationId,
    recipientId,
    type,
    title,
    message,
    relatedRequestId,
    relatedTaskId
  });
}

export async function listUserNotifications({ organizationId, userId, unreadOnly = false, limit = 30 }) {
  const filter = {
    organizationId,
    recipientId: userId
  };
  if (unreadOnly) {
    filter.isRead = false;
  }

  const [notifications, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(limit) || 30, 100))
      .lean(),
    Notification.countDocuments({
      organizationId,
      recipientId: userId,
      isRead: false
    })
  ]);

  return { notifications, unreadCount };
}

export async function markNotificationRead({ organizationId, userId, notificationId }) {
  const notification = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      organizationId,
      recipientId: userId
    },
    {
      $set: {
        isRead: true,
        readAt: new Date()
      }
    },
    { new: true }
  ).lean();

  return notification;
}

export async function markAllNotificationsRead({ organizationId, userId }) {
  const result = await Notification.updateMany(
    {
      organizationId,
      recipientId: userId,
      isRead: false
    },
    {
      $set: {
        isRead: true,
        readAt: new Date()
      }
    }
  );

  return { modifiedCount: result.modifiedCount };
}
