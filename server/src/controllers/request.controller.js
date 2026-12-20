import path from 'path';
import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import ApiError from '../utils/ApiError.js';
import {
  submitRequest,
  listRequests,
  getRequestDetails,
  getRequestAttachment,
  getRequestAttachmentDownloadInfo,
  cancelRequest
} from '../services/request.service.js';
import { submitAdditionalExpenseInfo } from '../services/finance.service.js';
import { getPurchaseLifecycleDocument } from '../services/procurement.service.js';
import { respondExpenseInfoSchema } from '../validators/finance.validator.js';

export const createRequest = asyncHandler(async (req, res) => {
  const requestType = req.body.requestType;
  if (!requestType) {
    throw new ApiError(400, 'requestType is required');
  }

  let payload = req.body.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      throw new ApiError(400, 'Invalid JSON in request payload');
    }
  }

  // Also support flat fields from FormData submissions
  if (!payload) {
    const { requestType: _rt, idempotencyKey: _ik, ...rest } = req.body;
    payload = rest;
  }

  const uploadedFile =
    req.file ||
    req.files?.attachment?.[0] ||
    req.files?.receipt?.[0] ||
    null;

  const result = await submitRequest({
    organizationId: req.organization._id,
    requester: req.user,
    membership: req.membership,
    requestType,
    rawPayload: payload,
    idempotencyKey: req.body.idempotencyKey,
    uploadedFile
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Request submitted successfully',
    data: result
  });
});

export const getRequests = asyncHandler(async (req, res) => {
  const requests = await listRequests({
    organizationId: req.organization._id,
    membership: req.membership,
    userId: req.user._id,
    onlyMine: false,
    status: req.query.status,
    requestType: req.query.requestType,
    search: req.query.search,
    limit: req.query.limit
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Requests retrieved',
    data: { requests }
  });
});

export const getMyRequests = asyncHandler(async (req, res) => {
  const requests = await listRequests({
    organizationId: req.organization._id,
    membership: req.membership,
    userId: req.user._id,
    onlyMine: true,
    status: req.query.status,
    requestType: req.query.requestType,
    search: req.query.search,
    limit: req.query.limit
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Personal requests retrieved',
    data: { requests }
  });
});

export const getRequestById = asyncHandler(async (req, res) => {
  const details = await getRequestDetails({
    organizationId: req.organization._id,
    requestId: req.params.id,
    userId: req.user._id,
    membership: req.membership
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Request details retrieved',
    data: details
  });
});

export const downloadRequestAttachment = asyncHandler(async (req, res) => {
  const attachment = await getRequestAttachment({
    organizationId: req.organization._id,
    requestId: req.params.id,
    userId: req.user._id,
    membership: req.membership
  });

  const safeFilename = path.basename(attachment.originalName).replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', attachment.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(attachment.buffer);
});

export const getRequestAttachmentUrl = asyncHandler(async (req, res) => {
  const info = await getRequestAttachmentDownloadInfo({
    organizationId: req.organization._id,
    requestId: req.params.id,
    userId: req.user._id,
    membership: req.membership
  });

  res.setHeader('Cache-Control', 'private, no-store');
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Attachment download link generated',
    data: info
  });
});

export const respondToExpenseInfoRequest = asyncHandler(async (req, res) => {
  const parsed = respondExpenseInfoSchema.safeParse({
    responseNote: req.body.responseNote
  });
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message || 'Response note is required');
  }

  const uploadedFile =
    req.file ||
    req.files?.attachment?.[0] ||
    req.files?.receipt?.[0] ||
    null;

  const request = await submitAdditionalExpenseInfo({
    organizationId: req.organization._id,
    requestId: req.params.id,
    requester: req.user,
    responseNote: parsed.data.responseNote,
    uploadedFile
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Additional expense information submitted to Finance',
    data: { request }
  });
});

export const downloadProcurementDocument = asyncHandler(async (req, res) => {
  const doc = await getPurchaseLifecycleDocument({
    organizationId: req.organization._id,
    requestId: req.params.id,
    docKind: req.params.docKind,
    docId: req.params.docId,
    userId: req.user._id,
    membership: req.membership
  });

  if (doc.mode === 's3') {
    res.setHeader('Cache-Control', 'private, no-store');
    return sendSuccess(res, {
      statusCode: 200,
      message: 'Signed URL generated',
      data: doc
    });
  }

  const safeFilename = path.basename(doc.originalName).replace(/["\r\n]/g, '_');
  res.setHeader('Content-Type', doc.contentType);
  res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  return res.send(doc.buffer);
});

export const cancelMyRequest = asyncHandler(async (req, res) => {
  const request = await cancelRequest({
    organizationId: req.organization._id,
    requestId: req.params.id,
    userId: req.user._id
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Request cancelled successfully',
    data: { request }
  });
});
