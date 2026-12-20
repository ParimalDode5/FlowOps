import ActivityLog from '../models/ActivityLog.js';

export async function recordActivity({
  organizationId,
  actorId,
  requestId = null,
  executionId = null,
  eventType,
  description,
  metadata = {}
}) {
  return ActivityLog.create({
    organizationId,
    actorId,
    requestId,
    executionId,
    eventType,
    description,
    metadata
  });
}

export async function getRequestActivityLogs({ organizationId, requestId }) {
  return ActivityLog.find({ organizationId, requestId })
    .populate('actorId', 'name email')
    .sort({ createdAt: 1 })
    .lean();
}
