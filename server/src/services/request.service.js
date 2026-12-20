import path from 'path';
import mongoose from 'mongoose';
import Request from '../models/Request.js';
import Workflow from '../models/Workflow.js';
import ApprovalTask from '../models/ApprovalTask.js';
import WorkflowExecution from '../models/WorkflowExecution.js';
import ApiError from '../utils/ApiError.js';
import { validateRequestPayload } from '../validators/request.validator.js';
import { startExecution } from '../engine/workflowEngine.js';
import { recordActivity, getRequestActivityLogs } from './activity.service.js';
import { verifyUploadedBuffer } from '../middleware/upload.js';
import StorageService from './storage/StorageService.js';
import { hydrateWorkflowDefaults } from '../engine/workflowDefinitions.js';
import { canAccessTask } from './approval.service.js';
import { hasCapability } from '../middleware/authorize.js';
import { createNotification } from './notification.service.js';

function resolveDocumentCategory(requestType) {
  if (requestType === 'leave') return 'medical_leave';
  if (requestType === 'expense') return 'expense_receipt';
  if (requestType === 'purchase') return 'purchase_quotation';
  return 'general';
}

function buildRequestTitle(requestType, payload) {
  if (requestType === 'leave') {
    const label = payload.leaveType.charAt(0).toUpperCase() + payload.leaveType.slice(1);
    return `${label} Leave (${payload.startDate.slice(0, 10)} to ${payload.endDate.slice(0, 10)})`;
  }
  if (requestType === 'expense') {
    return payload.expenseTitle;
  }
  return `Purchase: ${payload.itemName} (x${payload.quantity})`;
}

function parseCalendarDate(value) {
  const datePart = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  const parsed = new Date(value);
  parsed.setHours(0, 0, 0, 0);
  return parsed;
}

function validateLeavePolicy(payload, workflowConfig, uploadedFile) {
  const leaveTypes = Array.isArray(workflowConfig?.leaveTypes) ? workflowConfig.leaveTypes : [];
  const legacyAllowed = Array.isArray(workflowConfig?.allowedLeaveTypes)
    ? workflowConfig.allowedLeaveTypes
    : null;

  let matchedType = null;
  if (leaveTypes.length > 0) {
    matchedType = leaveTypes.find(
      (lt) =>
        lt.key.toLowerCase() === payload.leaveType.toLowerCase() ||
        lt.name.toLowerCase() === payload.leaveType.toLowerCase()
    );
    if (!matchedType || !matchedType.enabled) {
      throw new ApiError(
        400,
        `Leave type "${payload.leaveType}" is disabled or not available in your organization's leave policy`
      );
    }
  } else if (legacyAllowed && legacyAllowed.length > 0 && !legacyAllowed.includes(payload.leaveType)) {
    throw new ApiError(
      400,
      `Leave type "${payload.leaveType}" is not enabled under current organization leave policy`
    );
  }

  const start = parseCalendarDate(payload.startDate);
  const end = parseCalendarDate(payload.endDate);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (!workflowConfig?.allowPastDates && start < today) {
    throw new ApiError(400, 'Leave start date cannot be in the past according to leave policy');
  }

  const minNoticeDays = Number(workflowConfig?.minimumNoticeDays || 0);
  if (minNoticeDays > 0) {
    const earliest = new Date(today);
    earliest.setDate(earliest.getDate() + minNoticeDays);
    if (start < earliest) {
      throw new ApiError(
        400,
        `Leave policy requires at least ${minNoticeDays} day(s) of advance notice`
      );
    }
  }

  const diffDays = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
  const maxLeaveDays = Number(workflowConfig?.maxLeaveDays || 30);
  if (diffDays > maxLeaveDays) {
    throw new ApiError(400, `Leave duration (${diffDays} days) exceeds policy maximum of ${maxLeaveDays} days`);
  }

  if (workflowConfig?.formConfig?.requireComments && !String(payload.comments || '').trim()) {
    throw new ApiError(400, 'Additional comments are required by your organization leave policy');
  }

  const docRequiredByType =
    Boolean(matchedType?.requiresDocument) ||
    (matchedType?.documentRequiredAfterDays !== null &&
      matchedType?.documentRequiredAfterDays !== undefined &&
      diffDays > Number(matchedType.documentRequiredAfterDays));

  const docMandatoryGlobally = workflowConfig?.documentRequirementMode === 'mandatory';

  if ((docMandatoryGlobally || docRequiredByType) && !uploadedFile) {
    throw new ApiError(
      400,
      `Supporting document is required for ${matchedType?.name || payload.leaveType} (${diffDays} day(s))`
    );
  }

  return {
    ...payload,
    leaveType: matchedType ? matchedType.key : payload.leaveType,
    leaveTypeName: matchedType ? matchedType.name : payload.leaveType,
    totalDays: diffDays
  };
}

function validateExpensePolicy(payload, workflowConfig, uploadedFile) {
  const categories = Array.isArray(workflowConfig?.expenseCategories)
    ? workflowConfig.expenseCategories
    : [];

  let matchedCat = null;
  if (categories.length > 0) {
    matchedCat = categories.find(
      (c) =>
        c.key.toLowerCase() === payload.expenseCategory.toLowerCase() ||
        c.name.toLowerCase() === payload.expenseCategory.toLowerCase()
    );
    if (!matchedCat || !matchedCat.enabled) {
      throw new ApiError(
        400,
        `Expense category "${payload.expenseCategory}" is disabled or not available in your organization's expense policy`
      );
    }
  }

  const minAmount = Number(workflowConfig?.minAmount ?? 1);
  const maxAmount = Number(workflowConfig?.maxAmount ?? 10000000);
  if (payload.amount < minAmount) {
    throw new ApiError(400, `Expense amount must be at least ${minAmount}`);
  }
  if (payload.amount > maxAmount) {
    throw new ApiError(400, `Expense amount cannot exceed policy limit of ${maxAmount}`);
  }

  if (
    workflowConfig?.formConfig?.requireDescription !== false &&
    String(payload.description || '').trim().length < 5
  ) {
    throw new ApiError(400, 'Description must be at least 5 characters');
  }

  const receiptMode = workflowConfig?.receiptRequirement || 'optional';
  const receiptThreshold = Number(workflowConfig?.receiptRequiredAboveAmount ?? 0);
  const receiptRequired =
    receiptMode === 'mandatory' ||
    (receiptMode === 'above_threshold' && payload.amount > receiptThreshold);

  if (receiptRequired && !uploadedFile) {
    throw new ApiError(
      400,
      receiptMode === 'above_threshold'
        ? `Receipt attachment is mandatory for expenses above ${receiptThreshold}`
        : 'Receipt attachment is mandatory under your organization expense policy'
    );
  }

  return {
    ...payload,
    expenseCategory: matchedCat ? matchedCat.key : payload.expenseCategory,
    expenseCategoryName: matchedCat ? matchedCat.name : payload.expenseCategory
  };
}

function validatePurchasePolicy(payload, workflowConfig, uploadedFile) {
  const categories = Array.isArray(workflowConfig?.purchaseCategories)
    ? workflowConfig.purchaseCategories
    : [];

  let matchedCat = null;
  if (categories.length > 0) {
    matchedCat = categories.find(
      (c) =>
        c.key.toLowerCase() === payload.category.toLowerCase() ||
        c.name.toLowerCase() === payload.category.toLowerCase()
    );
    if (!matchedCat || !matchedCat.enabled) {
      throw new ApiError(
        400,
        `Purchase category "${payload.category}" is disabled or not available in your organization's purchase policy`
      );
    }
  }

  const maxPurchaseAmount = Number(workflowConfig?.maxPurchaseAmount ?? 50000000);
  if (payload.estimatedCost > maxPurchaseAmount) {
    throw new ApiError(
      400,
      `Estimated cost exceeds organization purchase limit of ${maxPurchaseAmount}`
    );
  }

  if (
    workflowConfig?.formConfig?.requireBusinessJustification !== false &&
    String(payload.businessJustification || '').trim().length < 5
  ) {
    throw new ApiError(400, 'Business justification must be at least 5 characters');
  }

  const quoteMode = workflowConfig?.quotationRequirement || 'optional';
  const quoteThreshold = Number(workflowConfig?.quotationRequiredAboveAmount ?? 10000);
  const docRequired =
    Boolean(workflowConfig?.supportingDocRequired) ||
    quoteMode === 'mandatory' ||
    (quoteMode === 'above_threshold' && payload.estimatedCost > quoteThreshold);

  if (docRequired && !uploadedFile) {
    throw new ApiError(
      400,
      quoteMode === 'above_threshold'
        ? `Quotation or supporting document is required for purchases above ${quoteThreshold}`
        : 'Quotation or supporting document is required under your organization purchase policy'
    );
  }

  return {
    ...payload,
    category: matchedCat ? matchedCat.key : payload.category,
    categoryName: matchedCat ? matchedCat.name : payload.category
  };
}

export async function submitRequest({
  organizationId,
  requester,
  membership,
  requestType,
  rawPayload,
  idempotencyKey,
  uploadedFile
}) {
  if (uploadedFile) {
    const ext = path.extname(uploadedFile.originalname || '').toLowerCase();
    const isValidSignature = verifyUploadedBuffer(uploadedFile.buffer, ext);
    if (!isValidSignature) {
      throw new ApiError(
        400,
        'Uploaded file signature does not match an allowed PDF, JPG, JPEG, PNG, or WEBP file'
      );
    }
  }

  if (idempotencyKey) {
    const existingDuplicate = await Request.findOne({
      organizationId,
      requesterId: requester._id,
      idempotencyKey
    }).lean();
    if (existingDuplicate) {
      throw new ApiError(409, 'Duplicate request submission detected');
    }
  }

  const validation = validateRequestPayload(requestType, rawPayload);
  if (!validation.success) {
    throw new ApiError(400, validation.errors[0]?.message || 'Invalid request payload', validation.errors);
  }

  const rawWorkflow = await Workflow.findOne({ organizationId, workflowType: requestType });
  if (!rawWorkflow) {
    throw new ApiError(404, `No workflow configured for request type "${requestType}"`);
  }
  const workflow = hydrateWorkflowDefaults(rawWorkflow);
  if (!workflow.isActive) {
    throw new ApiError(400, `The ${workflow.name} workflow is currently disabled by an administrator`);
  }

  if (uploadedFile) {
    const maxBytes = Math.min(Number(workflow.config?.maxAttachmentSizeMb || 5), 5) * 1024 * 1024;
    if (uploadedFile.size > maxBytes) {
      throw new ApiError(
        400,
        `Uploaded file exceeds the organization limit of ${workflow.config?.maxAttachmentSizeMb || 5} MB`
      );
    }
  }

  let normalizedPayload = validation.data;
  if (requestType === 'leave') {
    normalizedPayload = validateLeavePolicy(normalizedPayload, workflow.config, uploadedFile);
  } else if (requestType === 'expense') {
    normalizedPayload = validateExpensePolicy(normalizedPayload, workflow.config, uploadedFile);
  } else if (requestType === 'purchase') {
    normalizedPayload = validatePurchasePolicy(normalizedPayload, workflow.config, uploadedFile);
  }

  const requestId = new mongoose.Types.ObjectId();
  let attachment = null;
  if (uploadedFile) {
    attachment = await StorageService.uploadRequestAttachment({
      organizationId,
      requestId,
      uploadedBy: requester._id,
      buffer: uploadedFile.buffer,
      originalFilename: uploadedFile.originalname,
      contentType: uploadedFile.mimetype,
      documentCategory: resolveDocumentCategory(requestType)
    });
  }

  const title = buildRequestTitle(requestType, normalizedPayload);

  let request;
  try {
    const lifecycleFields =
      requestType === 'expense'
        ? {
            expenseLifecycle: {
              approvalStatus: 'submitted',
              reimbursementStatus: 'not_eligible',
              financeQueueStatus: 'none',
              reimbursementHistory: []
            }
          }
        : requestType === 'purchase'
        ? {
            purchaseLifecycle: {
              approvalStatus: 'submitted',
              procurementStatus: 'not_started',
              orderedQuantity: normalizedPayload.quantity || 1,
              deliveredQuantity: 0
            }
          }
        : {};

    request = await Request.create({
      _id: requestId,
      organizationId,
      requesterId: requester._id,
      workflowId: workflow._id,
      requestType,
      title,
      status: 'pending',
      currentStage: 'submitted',
      payload: normalizedPayload,
      attachment,
      idempotencyKey: idempotencyKey || null,
      ...lifecycleFields
    });
  } catch (err) {
    if (attachment) {
      await StorageService.deleteAttachment(attachment).catch(() => {});
    }
    throw err;
  }

  await recordActivity({
    organizationId,
    actorId: requester._id,
    requestId: request._id,
    eventType: 'request_submitted',
    description: `${requester.name} submitted ${requestType} request "${title}".`,
    metadata: { requestType }
  });

  const execution = await startExecution({
    organizationId,
    workflow,
    request,
    requesterMembership: membership
  });

  const refreshedRequest = await Request.findById(request._id)
    .populate('requesterId', 'name email jobTitle')
    .populate('workflowId', 'name workflowType version')
    .lean();

  return { request: refreshedRequest, execution };
}

export async function listRequests({
  organizationId,
  membership,
  userId,
  onlyMine = false,
  status,
  requestType,
  search,
  limit = 50
}) {
  const filter = { organizationId };

  if (onlyMine || (membership.role === 'employee' && !hasCapability(membership, 'finance') && !hasCapability(membership, 'procurement'))) {
    filter.requesterId = userId;
  } else if (!['owner', 'admin'].includes(membership.role)) {
    const orConditions = [{ requesterId: userId }];

    if (membership.role === 'hr') {
      orConditions.push({ requestType: 'leave' });
    }
    if (hasCapability(membership, 'finance')) {
      orConditions.push({ requestType: 'expense' }, { requestType: 'purchase' });
    }
    if (hasCapability(membership, 'procurement')) {
      orConditions.push({ requestType: 'purchase' });
    }
    if (membership.role === 'manager') {
      const teamMemberships = await Request.db
        .model('Membership')
        .find({ organizationId, managerId: userId })
        .select('userId')
        .lean();
      const teamUserIds = teamMemberships.map((m) => m.userId);
      const assignedTasks = await ApprovalTask.find({ organizationId, assigneeId: userId })
        .select('requestId')
        .lean();
      const assignedReqIds = assignedTasks.map((t) => t.requestId);

      orConditions.push(
        { requesterId: { $in: teamUserIds } },
        { _id: { $in: assignedReqIds } }
      );
    }

    filter.$or = orConditions;
  }

  if (status) filter.status = status;
  if (requestType) filter.requestType = requestType;
  if (search) {
    filter.title = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  }

  return Request.find(filter)
    .populate('requesterId', 'name email jobTitle')
    .populate('workflowId', 'name workflowType version')
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(limit) || 50, 100))
    .lean();
}

async function resolveRelationshipFlags({ organizationId, request, userId, tasks }) {
  const requesterId = request.requesterId?._id || request.requesterId;
  const isRequester = String(requesterId) === String(userId);
  const taskList =
    tasks || (await ApprovalTask.find({ organizationId, requestId: request._id }).lean());
  const isAssignedApprover = taskList.some(
    (t) => String(t.assigneeId?._id || t.assigneeId) === String(userId)
  );

  let isDirectManager = false;
  if (!isRequester && !isAssignedApprover) {
    const reqMembership = await Request.db
      .model('Membership')
      .findOne({ organizationId, userId: requesterId })
      .lean();
    isDirectManager = Boolean(reqMembership && String(reqMembership.managerId) === String(userId));
  }

  return { isRequester, isAssignedApprover, isDirectManager, taskList };
}

async function assertCanViewRequest({ organizationId, request, userId, membership, tasks }) {
  const { isRequester, isAssignedApprover, isDirectManager } = await resolveRelationshipFlags({
    organizationId,
    request,
    userId,
    tasks
  });

  if (isRequester || isAssignedApprover) {
    return;
  }

  if (request.requestType === 'expense' && hasCapability(membership, 'finance')) {
    return;
  }

  if (
    request.requestType === 'purchase' &&
    (hasCapability(membership, 'procurement') || hasCapability(membership, 'finance'))
  ) {
    return;
  }

  if (membership.role === 'employee') {
    throw new ApiError(403, 'You are not authorized to view this request');
  }

  if (membership.role === 'manager' && !isDirectManager) {
    throw new ApiError(403, 'You are not authorized to view this request');
  }

  if (membership.role === 'hr' && request.requestType !== 'leave') {
    throw new ApiError(403, 'HR can only view company leave requests or their own requests');
  }
}

async function assertCanAccessAttachment({ organizationId, request, userId, membership }) {
  const { isRequester, isAssignedApprover, isDirectManager } = await resolveRelationshipFlags({
    organizationId,
    request,
    userId
  });

  if (request.requestType === 'leave') {
    // Sensitive leave/medical documents: strictly requester, assigned manager/approver, or HR.
    // Admins, Finance, and Procurement do NOT automatically gain access.
    const allowed =
      isRequester ||
      isAssignedApprover ||
      isDirectManager ||
      membership.role === 'hr';

    if (!allowed) {
      throw new ApiError(
        403,
        'You are not authorized to access this leave supporting document'
      );
    }
    return;
  }

  // Expense / purchase attachments: requester, approvers, direct manager, owner/admin, plus scoped finance/procurement
  const isFinanceExpenseAccess =
    request.requestType === 'expense' && hasCapability(membership, 'finance');
  const isProcurementAccess =
    request.requestType === 'purchase' &&
    (hasCapability(membership, 'procurement') || hasCapability(membership, 'finance'));

  const allowedNonLeave =
    isRequester ||
    isAssignedApprover ||
    isDirectManager ||
    isFinanceExpenseAccess ||
    isProcurementAccess ||
    ['owner', 'admin'].includes(membership.role);

  if (!allowedNonLeave) {
    throw new ApiError(403, 'You are not authorized to access this attachment');
  }
}

export async function getRequestDetails({ organizationId, requestId, userId, membership }) {
  const request = await Request.findOne({ _id: requestId, organizationId })
    .populate('requesterId', 'name email jobTitle')
    .populate('workflowId', 'name workflowType version config')
    .lean();

  if (!request) {
    throw new ApiError(404, 'Request not found');
  }

  const tasks = await ApprovalTask.find({ organizationId, requestId: request._id })
    .populate('assigneeId', 'name email')
    .populate('decidedBy', 'name email')
    .sort({ createdAt: 1 })
    .lean();

  await assertCanViewRequest({ organizationId, request, userId, membership, tasks });

  const [execution, activityLogs] = await Promise.all([
    WorkflowExecution.findOne({ organizationId, requestId: request._id }).lean(),
    getRequestActivityLogs({ organizationId, requestId: request._id })
  ]);

  const isRequester = String(request.requesterId?._id || request.requesterId) === String(userId);
  const canDecideStatus =
    ['pending', 'in_review'].includes(request.status) &&
    execution?.status === 'waiting_for_approval' &&
    !isRequester;

  const actionableTask = canDecideStatus
    ? tasks.find(
        (task) =>
          task.status === 'pending' && canAccessTask(task, userId, membership.role)
      ) || null
    : null;

  return {
    request,
    execution,
    tasks,
    activityLogs,
    actionableTaskId: actionableTask ? String(actionableTask._id) : null
  };
}

export async function getRequestAttachment({ organizationId, requestId, userId, membership }) {
  const request = await Request.findOne({ _id: requestId, organizationId }).lean();
  if (!request) {
    throw new ApiError(404, 'Request not found');
  }

  await assertCanAccessAttachment({ organizationId, request, userId, membership });

  if (!request.attachment?.objectKey && !request.attachment?.storedName) {
    throw new ApiError(404, 'No attachment exists for this request');
  }

  const originalName =
    request.attachment.originalFilename ||
    request.attachment.originalName ||
    request.attachment.storedName ||
    'attachment';
  const ext = path.extname(originalName).toLowerCase();
  const downloaded = await StorageService.downloadAttachment(request.attachment);

  if (ext && !verifyUploadedBuffer(downloaded.buffer, ext)) {
    throw new ApiError(400, 'Attachment failed integrity verification');
  }

  return {
    buffer: downloaded.buffer,
    originalName,
    mimeType:
      request.attachment.contentType ||
      request.attachment.mimeType ||
      downloaded.contentType ||
      'application/octet-stream',
    storageProvider: request.attachment.storageProvider || 'local'
  };
}

export async function getRequestAttachmentDownloadInfo({
  organizationId,
  requestId,
  userId,
  membership
}) {
  const request = await Request.findOne({ _id: requestId, organizationId }).lean();
  if (!request) {
    throw new ApiError(404, 'Request not found');
  }

  await assertCanAccessAttachment({ organizationId, request, userId, membership });

  if (!request.attachment?.objectKey && !request.attachment?.storedName) {
    throw new ApiError(404, 'No attachment exists for this request');
  }

  const originalName =
    request.attachment.originalFilename ||
    request.attachment.originalName ||
    request.attachment.storedName ||
    'attachment';
  const contentType =
    request.attachment.contentType || request.attachment.mimeType || 'application/octet-stream';

  const signed = await StorageService.getSignedDownloadUrl(request.attachment);
  if (signed?.url) {
    return {
      storageProvider: 's3',
      downloadUrl: signed.url,
      expiresInSeconds: signed.expiresInSeconds,
      originalName,
      contentType
    };
  }

  return {
    storageProvider: 'local',
    downloadUrl: `/api/requests/${String(request._id)}/attachment`,
    expiresInSeconds: null,
    originalName,
    contentType
  };
}

export async function cancelRequest({ organizationId, requestId, userId }) {
  const request = await Request.findOne({ _id: requestId, organizationId, requesterId: userId });
  if (!request) {
    throw new ApiError(404, 'Request not found');
  }

  if (!['pending', 'in_review'].includes(request.status)) {
    throw new ApiError(409, `Cannot cancel a request with status "${request.status}"`);
  }

  request.status = 'cancelled';
  request.currentStage = 'cancelled';
  request.decidedAt = new Date();
  await request.save();

  await ApprovalTask.updateMany(
    { organizationId, requestId: request._id, status: 'pending' },
    { $set: { status: 'cancelled', decidedAt: new Date() } }
  );

  if (request.executionId) {
    await WorkflowExecution.findOneAndUpdate(
      { _id: request.executionId, organizationId, status: 'waiting_for_approval' },
      { $set: { status: 'rejected', completedAt: new Date() } }
    );
  }

  await recordActivity({
    organizationId,
    actorId: userId,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'request_cancelled',
    description: `Request "${request.title}" was cancelled by the requester.`
  });

  return request;
}
