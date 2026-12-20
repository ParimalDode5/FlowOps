import crypto from 'crypto';
import path from 'path';
import mongoose from 'mongoose';
import Request from '../models/Request.js';
import ApiError from '../utils/ApiError.js';
import { recordActivity } from './activity.service.js';
import { createNotification } from './notification.service.js';
import { verifyUploadedBuffer } from '../middleware/upload.js';
import StorageService from './storage/StorageService.js';

async function uploadProcurementDocIfPresent({
  uploadedFile,
  organizationId,
  requestId,
  uploadedBy,
  documentCategory
}) {
  if (!uploadedFile) return null;
  const ext = path.extname(uploadedFile.originalname || '').toLowerCase();
  if (!verifyUploadedBuffer(uploadedFile.buffer, ext)) {
    throw new ApiError(
      400,
      'Uploaded file signature does not match an allowed PDF, JPG, JPEG, PNG, or WEBP file'
    );
  }
  return StorageService.uploadRequestAttachment({
    organizationId,
    requestId,
    uploadedBy,
    buffer: uploadedFile.buffer,
    originalFilename: uploadedFile.originalname,
    contentType: uploadedFile.mimetype,
    documentCategory
  });
}

export async function getProcurementDashboard({ organizationId }) {
  const orgObjectId = new mongoose.Types.ObjectId(organizationId);
  const [summaryAgg, recentPurchases] = await Promise.all([
    Request.aggregate([
      { $match: { organizationId: orgObjectId, requestType: 'purchase' } },
      {
        $project: {
          status: 1,
          currentStage: 1,
          approvalStatus: { $ifNull: ['$purchaseLifecycle.approvalStatus', '$status'] },
          procurementStatus: { $ifNull: ['$purchaseLifecycle.procurementStatus', 'not_started'] },
          estimatedCost: { $ifNull: ['$payload.estimatedCost', 0] }
        }
      },
      {
        $group: {
          _id: null,
          newRequisitions: {
            $sum: { $cond: [{ $in: ['$status', ['pending', 'in_review']] }, 1, 0] }
          },
          pendingProcurementReview: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'approved'] },
                    { $in: ['$procurementStatus', ['not_started', 'pending_review']] }
                  ]
                },
                1,
                0
              ]
            }
          },
          waitingBudgetApproval: {
            $sum: { $cond: [{ $eq: ['$status', 'in_review'] }, 1, 0] }
          },
          approvedPurchases: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] }
          },
          ordersPlaced: {
            $sum: { $cond: [{ $eq: ['$procurementStatus', 'ordered'] }, 1, 0] }
          },
          pendingDeliveries: {
            $sum: {
              $cond: [{ $in: ['$procurementStatus', ['ordered', 'partially_received']] }, 1, 0]
            }
          },
          partiallyReceivedOrders: {
            $sum: { $cond: [{ $eq: ['$procurementStatus', 'partially_received'] }, 1, 0] }
          },
          completedPurchases: {
            $sum: { $cond: [{ $in: ['$procurementStatus', ['received', 'closed']] }, 1, 0] }
          },
          totalApprovedSpend: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, '$estimatedCost', 0] }
          }
        }
      }
    ]),
    Request.find({ organizationId, requestType: 'purchase' })
      .populate('requesterId', 'name email jobTitle')
      .sort({ createdAt: -1 })
      .limit(12)
      .lean()
  ]);

  const metrics = summaryAgg[0] || {
    newRequisitions: 0,
    pendingProcurementReview: 0,
    waitingBudgetApproval: 0,
    approvedPurchases: 0,
    ordersPlaced: 0,
    pendingDeliveries: 0,
    partiallyReceivedOrders: 0,
    completedPurchases: 0,
    totalApprovedSpend: 0
  };

  return { metrics, recentPurchases };
}

export async function listProcurementPurchases({
  organizationId,
  procurementStatus,
  approvalStatus,
  search
}) {
  const filter = { organizationId, requestType: 'purchase' };

  if (procurementStatus) {
    filter['purchaseLifecycle.procurementStatus'] = procurementStatus;
  }
  if (approvalStatus) {
    filter['purchaseLifecycle.approvalStatus'] = approvalStatus;
  }
  if (search) {
    filter.title = {
      $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      $options: 'i'
    };
  }

  return Request.find(filter)
    .populate('requesterId', 'name email jobTitle')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
}

export async function addSupplierQuotation({
  organizationId,
  requestId,
  actor,
  quotation,
  uploadedFile
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  });

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  if (['rejected', 'cancelled'].includes(request.status)) {
    throw new ApiError(409, 'Cannot add quotations to a rejected or cancelled purchase request');
  }

  if (request.purchaseLifecycle?.procurementStatus === 'closed') {
    throw new ApiError(409, 'Cannot add quotations to a closed purchase');
  }

  const attachment = await uploadProcurementDocIfPresent({
    uploadedFile,
    organizationId,
    requestId: request._id,
    uploadedBy: actor._id,
    documentCategory: 'purchase_quotation'
  });

  const quotationId = `qt_${crypto.randomBytes(6).toString('hex')}`;
  const entry = {
    quotationId,
    supplierName: quotation.supplierName,
    quotedAmount: Number(quotation.quotedAmount),
    currency: quotation.currency || 'INR',
    deliveryEstimate: quotation.deliveryEstimate || '',
    validityDate: quotation.validityDate ? new Date(quotation.validityDate) : null,
    comments: quotation.comments || '',
    attachment,
    addedBy: actor._id,
    createdAt: new Date()
  };

  const prev = request.purchaseLifecycle || {};
  request.purchaseLifecycle = {
    ...prev,
    approvalStatus:
      prev.approvalStatus || (request.status === 'approved' ? 'approved_for_purchase' : 'pending_approval'),
    procurementStatus:
      prev.procurementStatus && prev.procurementStatus !== 'not_started'
        ? prev.procurementStatus
        : 'pending_review',
    handledBy: actor._id,
    quotations: [...(prev.quotations || []), entry]
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'quotation_added',
    description: `${actor.name} recorded vendor quotation from ${quotation.supplierName} (${entry.currency} ${entry.quotedAmount}).`,
    metadata: { quotationId, supplierName: quotation.supplierName, quotedAmount: entry.quotedAmount }
  });

  return Request.findById(request._id).populate('requesterId', 'name email jobTitle').lean();
}

export async function selectRecommendedSupplier({
  organizationId,
  requestId,
  actor,
  quotationId,
  selectionReason
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  });

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  const prev = request.purchaseLifecycle || {};
  const matched = (prev.quotations || []).find((q) => q.quotationId === quotationId);
  if (!matched) {
    throw new ApiError(404, 'Selected supplier quotation not found on this purchase request');
  }

  request.purchaseLifecycle = {
    ...prev,
    selectedQuotationId: matched.quotationId,
    selectedSupplier: matched.supplierName,
    selectionReason,
    handledBy: actor._id
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'supplier_selected',
    description: `${actor.name} selected vendor ${matched.supplierName}: ${selectionReason}`,
    metadata: { quotationId, selectedSupplier: matched.supplierName }
  });

  return Request.findById(request._id).populate('requesterId', 'name email jobTitle').lean();
}

export async function createPurchaseOrder({
  organizationId,
  requestId,
  actor,
  poNumber,
  selectedSupplier,
  orderDate,
  expectedDeliveryDate,
  procurementNotes = '',
  uploadedFile
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  });

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  if (String(request.requesterId) === String(actor._id)) {
    throw new ApiError(403, 'Procurement users cannot issue a purchase order for their own requisition');
  }

  if (request.status !== 'approved') {
    throw new ApiError(400, 'Purchase requisition must complete approvals before a PO can be placed');
  }

  const prev = request.purchaseLifecycle || {};
  if (prev.procurementStatus === 'closed') {
    throw new ApiError(409, 'Purchase is already closed');
  }

  const resolvedSupplier = selectedSupplier || prev.selectedSupplier;
  if (!resolvedSupplier) {
    throw new ApiError(400, 'A supplier must be selected or provided before creating a purchase order');
  }

  const poDocument = await uploadProcurementDocIfPresent({
    uploadedFile,
    organizationId,
    requestId: request._id,
    uploadedBy: actor._id,
    documentCategory: 'purchase_order'
  });

  const orderedQty = Number(request.payload?.quantity || prev.orderedQuantity || 1);

  request.purchaseLifecycle = {
    ...prev,
    approvalStatus: 'approved_for_purchase',
    procurementStatus: 'ordered',
    selectedSupplier: resolvedSupplier,
    poNumber,
    orderDate: orderDate ? new Date(orderDate) : new Date(),
    expectedDeliveryDate: expectedDeliveryDate ? new Date(expectedDeliveryDate) : null,
    poDocument: poDocument || prev.poDocument || null,
    orderedQuantity: orderedQty,
    deliveredQuantity: prev.deliveredQuantity || 0,
    procurementNotes: procurementNotes || prev.procurementNotes || '',
    handledBy: actor._id
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'purchase_order_created',
    description: `${actor.name} placed PO #${poNumber} with ${resolvedSupplier}.`,
    metadata: { poNumber, selectedSupplier: resolvedSupplier }
  });

  await createNotification({
    organizationId,
    recipientId: request.requesterId,
    type: 'purchase_order_updated',
    title: 'Purchase order placed',
    message: `PO #${poNumber} was issued to ${resolvedSupplier} for "${request.title}".`,
    relatedRequestId: request._id
  });

  return Request.findById(request._id).populate('requesterId', 'name email jobTitle').lean();
}

export async function recordPurchaseDelivery({
  organizationId,
  requestId,
  actor,
  receivedQuantity,
  note = '',
  uploadedFile
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  });

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  const prev = request.purchaseLifecycle || {};
  if (!['ordered', 'partially_received'].includes(prev.procurementStatus)) {
    throw new ApiError(400, 'Purchase order must be placed before deliveries can be recorded');
  }

  const orderedQty = Number(prev.orderedQuantity || request.payload?.quantity || 1);
  const currentDelivered = Number(prev.deliveredQuantity || 0);
  const nextDelivered = currentDelivered + Number(receivedQuantity);

  if (nextDelivered > orderedQty) {
    throw new ApiError(
      400,
      `Received quantity exceeds remaining ordered quantity (${orderedQty - currentDelivered} remaining)`
    );
  }

  const deliveryAttachment = await uploadProcurementDocIfPresent({
    uploadedFile,
    organizationId,
    requestId: request._id,
    uploadedBy: actor._id,
    documentCategory: 'delivery_evidence'
  });

  const nextProcurementStatus = nextDelivered >= orderedQty ? 'received' : 'partially_received';

  request.purchaseLifecycle = {
    ...prev,
    procurementStatus: nextProcurementStatus,
    orderedQuantity: orderedQty,
    deliveredQuantity: nextDelivered,
    deliveries: [
      ...(prev.deliveries || []),
      {
        receivedQuantity: Number(receivedQuantity),
        note,
        attachment: deliveryAttachment,
        recordedBy: actor._id,
        recordedAt: new Date()
      }
    ],
    handledBy: actor._id
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'delivery_recorded',
    description: `${actor.name} recorded delivery of ${receivedQuantity} unit(s) (${nextDelivered}/${orderedQty} received).`,
    metadata: { receivedQuantity, nextDelivered, orderedQty, status: nextProcurementStatus }
  });

  await createNotification({
    organizationId,
    recipientId: request.requesterId,
    type: 'delivery_recorded',
    title: nextProcurementStatus === 'received' ? 'Purchase fully received' : 'Partial delivery recorded',
    message: `${nextDelivered}/${orderedQty} unit(s) received for "${request.title}".`,
    relatedRequestId: request._id
  });

  return Request.findById(request._id).populate('requesterId', 'name email jobTitle').lean();
}

export async function closeCompletedPurchase({
  organizationId,
  requestId,
  actor,
  procurementNotes = ''
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  });

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  const prev = request.purchaseLifecycle || {};
  if (prev.procurementStatus === 'closed') {
    throw new ApiError(409, 'Purchase is already closed');
  }
  if (prev.procurementStatus !== 'received') {
    throw new ApiError(400, 'Purchase must be fully received before closing');
  }

  request.purchaseLifecycle = {
    ...prev,
    procurementStatus: 'closed',
    procurementNotes: procurementNotes || prev.procurementNotes || '',
    closedAt: new Date(),
    closedBy: actor._id,
    handledBy: actor._id
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'purchase_closed',
    description: `${actor.name} closed purchase "${request.title}" after full delivery.`,
    metadata: { poNumber: prev.poNumber }
  });

  await createNotification({
    organizationId,
    recipientId: request.requesterId,
    type: 'purchase_closed',
    title: 'Purchase completed and closed',
    message: `Procurement for "${request.title}" (PO #${prev.poNumber || 'N/A'}) is now closed.`,
    relatedRequestId: request._id
  });

  return Request.findById(request._id).populate('requesterId', 'name email jobTitle').lean();
}

export async function getPurchaseLifecycleDocument({
  organizationId,
  requestId,
  docKind,
  docId,
  userId,
  membership
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'purchase'
  }).lean();

  if (!request) {
    throw new ApiError(404, 'Purchase request not found');
  }

  const isRequester = String(request.requesterId) === String(userId);
  const canAccess =
    isRequester ||
    ['owner', 'admin'].includes(membership.role) ||
    (Array.isArray(membership.capabilities) &&
      (membership.capabilities.includes('procurement') ||
        membership.capabilities.includes('finance')));

  if (!canAccess) {
    throw new ApiError(403, 'You are not authorized to access this procurement document');
  }

  const life = request.purchaseLifecycle || {};
  let docMeta = null;

  if (docKind === 'po') {
    docMeta = life.poDocument;
  } else if (docKind === 'quotation') {
    const qt = (life.quotations || []).find((q) => q.quotationId === docId);
    docMeta = qt?.attachment || null;
  } else if (docKind === 'delivery') {
    const idx = Number(docId);
    docMeta = Number.isInteger(idx) && idx >= 0 ? life.deliveries?.[idx]?.attachment : null;
  }

  if (!docMeta || (!docMeta.objectKey && !docMeta.storedName)) {
    throw new ApiError(404, 'Requested procurement document not found');
  }

  const originalName = docMeta.originalFilename || docMeta.originalName || 'document';
  const contentType = docMeta.contentType || docMeta.mimeType || 'application/octet-stream';
  const signed = await StorageService.getSignedDownloadUrl(docMeta);
  if (signed?.url) {
    return { mode: 's3', downloadUrl: signed.url, expiresInSeconds: signed.expiresInSeconds, originalName, contentType };
  }

  const downloaded = await StorageService.downloadAttachment(docMeta);
  return { mode: 'local', buffer: downloaded.buffer, originalName, contentType };
}
