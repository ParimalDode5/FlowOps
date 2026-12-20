import path from 'path';
import mongoose from 'mongoose';
import Request from '../models/Request.js';
import Membership from '../models/Membership.js';
import ApiError from '../utils/ApiError.js';
import { recordActivity } from './activity.service.js';
import { createNotification } from './notification.service.js';
import { verifyUploadedBuffer } from '../middleware/upload.js';
import StorageService from './storage/StorageService.js';

export function normalizeLegacyExpenseForDisplay(req) {
  if (!req || req.requestType !== 'expense') return req;
  if (req.expenseLifecycle && typeof req.expenseLifecycle === 'object') {
    return req;
  }

  const fallbackApprovalStatus =
    req.status === 'approved'
      ? 'approved'
      : req.status === 'rejected'
      ? 'rejected'
      : req.status === 'in_review'
      ? 'waiting_for_approval'
      : 'submitted';

  return {
    ...req,
    expenseLifecycle: {
      approvalStatus: fallbackApprovalStatus,
      reimbursementStatus: 'not_eligible',
      financeQueueStatus: 'none',
      reimbursementHistory: []
    }
  };
}

export async function getFinanceDashboard({ organizationId }) {
  const orgObjectId = new mongoose.Types.ObjectId(organizationId);
  const baseMatch = { organizationId: orgObjectId, requestType: 'expense' };

  const [summaryAgg, byCategory, byMonth, recentQueue] = await Promise.all([
    Request.aggregate([
      { $match: baseMatch },
      {
        $project: {
          status: 1,
          amount: { $ifNull: ['$payload.amount', 0] },
          approvalStatus: { $ifNull: ['$expenseLifecycle.approvalStatus', '$status'] },
          reimbursementStatus: { $ifNull: ['$expenseLifecycle.reimbursementStatus', 'not_eligible'] },
          financeQueueStatus: { $ifNull: ['$expenseLifecycle.financeQueueStatus', 'none'] }
        }
      },
      {
        $group: {
          _id: null,
          approvedExpenses: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] }
          },
          rejectedExpenses: {
            $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] }
          },
          pendingFinanceReviews: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'approved'] },
                    { $in: ['$financeQueueStatus', ['queued', 'in_review']] }
                  ]
                },
                1,
                0
              ]
            }
          },
          pendingReimbursements: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'approved'] },
                    { $in: ['$reimbursementStatus', ['pending_payment', 'processing', 'on_hold']] }
                  ]
                },
                1,
                0
              ]
            }
          },
          paidReimbursements: {
            $sum: { $cond: [{ $eq: ['$reimbursementStatus', 'paid'] }, 1, 0] }
          },
          totalApprovedAmount: {
            $sum: { $cond: [{ $eq: ['$status', 'approved'] }, '$amount', 0] }
          },
          outstandingReimbursementAmount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$status', 'approved'] },
                    { $ne: ['$reimbursementStatus', 'paid'] }
                  ]
                },
                '$amount',
                0
              ]
            }
          },
          totalPaidAmount: {
            $sum: { $cond: [{ $eq: ['$reimbursementStatus', 'paid'] }, '$amount', 0] }
          }
        }
      }
    ]),
    Request.aggregate([
      { $match: { ...baseMatch, status: 'approved' } },
      {
        $group: {
          _id: { $ifNull: ['$payload.expenseCategory', 'other'] },
          count: { $sum: 1 },
          totalAmount: { $sum: { $ifNull: ['$payload.amount', 0] } }
        }
      },
      { $sort: { totalAmount: -1 } }
    ]),
    Request.aggregate([
      { $match: { ...baseMatch, status: 'approved' } },
      {
        $group: {
          _id: {
            $dateToString: { format: '%Y-%m', date: '$createdAt' }
          },
          count: { $sum: 1 },
          approvedAmount: { $sum: { $ifNull: ['$payload.amount', 0] } },
          paidAmount: {
            $sum: {
              $cond: [
                { $eq: ['$expenseLifecycle.reimbursementStatus', 'paid'] },
                { $ifNull: ['$payload.amount', 0] },
                0
              ]
            }
          }
        }
      },
      { $sort: { _id: 1 } }
    ]),
    Request.find({ organizationId, requestType: 'expense', status: 'approved' })
      .populate('requesterId', 'name email jobTitle')
      .populate('expenseLifecycle.processedBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(12)
      .lean()
  ]);

  const summary = summaryAgg[0] || {
    approvedExpenses: 0,
    rejectedExpenses: 0,
    pendingFinanceReviews: 0,
    pendingReimbursements: 0,
    paidReimbursements: 0,
    totalApprovedAmount: 0,
    outstandingReimbursementAmount: 0,
    totalPaidAmount: 0
  };

  return {
    metrics: summary,
    byCategory: byCategory.map((item) => ({
      category: item._id,
      count: item.count,
      totalAmount: item.totalAmount
    })),
    byMonth: byMonth.map((item) => ({
      month: item._id,
      count: item.count,
      approvedAmount: item.approvedAmount,
      paidAmount: item.paidAmount
    })),
    recentQueue: recentQueue.map(normalizeLegacyExpenseForDisplay)
  };
}

export async function listFinanceExpenses({
  organizationId,
  reimbursementStatus,
  approvalStatus,
  search
}) {
  const filter = { organizationId, requestType: 'expense' };

  if (reimbursementStatus) {
    if (reimbursementStatus === 'not_eligible') {
      filter.$or = [
        { 'expenseLifecycle.reimbursementStatus': 'not_eligible' },
        { expenseLifecycle: { $exists: false } },
        { expenseLifecycle: null }
      ];
    } else {
      filter['expenseLifecycle.reimbursementStatus'] = reimbursementStatus;
    }
  }
  if (approvalStatus) {
    if (approvalStatus === 'waiting_for_approval') {
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { 'expenseLifecycle.approvalStatus': 'waiting_for_approval' },
            { expenseLifecycle: { $exists: false }, status: 'in_review' },
            { expenseLifecycle: null, status: 'in_review' }
          ]
        }
      ];
    } else {
      filter['expenseLifecycle.approvalStatus'] = approvalStatus;
    }
  }
  if (search) {
    filter.title = {
      $regex: String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      $options: 'i'
    };
  }

  const rows = await Request.find(filter)
    .populate('requesterId', 'name email jobTitle')
    .populate('expenseLifecycle.processedBy', 'name email')
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  return rows.map(normalizeLegacyExpenseForDisplay);
}

export async function reviewExpenseCompliance({
  organizationId,
  requestId,
  actor,
  policyCompliant,
  financeNotes = ''
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'expense'
  });

  if (!request) {
    throw new ApiError(404, 'Expense request not found');
  }

  if (String(request.requesterId) === String(actor._id)) {
    throw new ApiError(403, 'Finance users cannot review their own expense requests');
  }

  if (request.status !== 'approved') {
    throw new ApiError(400, 'Expense must finish workflow approval before Finance review');
  }

  const prev = request.expenseLifecycle || {};
  request.expenseLifecycle = {
    ...prev,
    policyCompliant: policyCompliant !== undefined ? policyCompliant : prev.policyCompliant,
    financeNotes: financeNotes || prev.financeNotes || '',
    financeQueueStatus: prev.reimbursementStatus === 'paid' ? 'completed' : 'in_review'
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'finance_review_updated',
    description: `${actor.name} updated Finance compliance review for "${request.title}".`,
    metadata: { policyCompliant, financeNotes }
  });

  return Request.findById(request._id)
    .populate('requesterId', 'name email jobTitle')
    .populate('expenseLifecycle.processedBy', 'name email')
    .lean();
}

export async function requestAdditionalExpenseInfo({
  organizationId,
  requestId,
  actor,
  message
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'expense'
  });

  if (!request) {
    throw new ApiError(404, 'Expense request not found');
  }

  if (String(request.requesterId) === String(actor._id)) {
    throw new ApiError(403, 'Finance users cannot request info on their own expense requests');
  }

  if (request.status !== 'approved') {
    throw new ApiError(400, 'Only approved expenses in Finance review can be placed on hold for info');
  }

  if (request.expenseLifecycle?.reimbursementStatus === 'paid') {
    throw new ApiError(409, 'Expense has already been reimbursed');
  }

  const prev = request.expenseLifecycle || {};
  request.expenseLifecycle = {
    ...prev,
    approvalStatus: 'needs_information',
    reimbursementStatus: 'on_hold',
    financeQueueStatus: 'in_review',
    requestedInfoMessage: message,
    requestedInfoBy: actor._id,
    requestedInfoAt: new Date(),
    reimbursementHistory: [
      ...(prev.reimbursementHistory || []),
      {
        status: 'on_hold',
        note: `Additional info requested: ${message}`,
        actorId: actor._id,
        createdAt: new Date()
      }
    ]
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'expense_info_requested',
    description: `${actor.name} requested additional information for "${request.title}": ${message}`,
    metadata: { message }
  });

  await createNotification({
    organizationId,
    recipientId: request.requesterId,
    type: 'expense_info_requested',
    title: 'Additional expense information required',
    message: `Finance requested clarification on "${request.title}": ${message}`,
    relatedRequestId: request._id
  });

  return Request.findById(request._id)
    .populate('requesterId', 'name email jobTitle')
    .populate('expenseLifecycle.processedBy', 'name email')
    .lean();
}

export async function submitAdditionalExpenseInfo({
  organizationId,
  requestId,
  requester,
  responseNote,
  uploadedFile
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requesterId: requester._id,
    requestType: 'expense'
  });

  if (!request) {
    throw new ApiError(404, 'Expense request not found');
  }

  if (request.expenseLifecycle?.approvalStatus !== 'needs_information') {
    throw new ApiError(409, 'This expense is not awaiting additional information');
  }

  if (uploadedFile) {
    const ext = path.extname(uploadedFile.originalname || '').toLowerCase();
    if (!verifyUploadedBuffer(uploadedFile.buffer, ext)) {
      throw new ApiError(
        400,
        'Uploaded file signature does not match an allowed PDF, JPG, JPEG, PNG, or WEBP file'
      );
    }
    const oldAttachment = request.attachment;
    request.attachment = await StorageService.uploadRequestAttachment({
      organizationId,
      requestId: request._id,
      uploadedBy: requester._id,
      buffer: uploadedFile.buffer,
      originalFilename: uploadedFile.originalname,
      contentType: uploadedFile.mimetype,
      documentCategory: 'expense_receipt'
    });
    if (oldAttachment) {
      await StorageService.deleteAttachment(oldAttachment).catch(() => {});
    }
  }

  const prev = request.expenseLifecycle || {};
  request.expenseLifecycle = {
    ...prev,
    approvalStatus: 'approved',
    reimbursementStatus: 'pending_payment',
    financeQueueStatus: 'queued',
    infoResponseNote: responseNote,
    infoSubmittedAt: new Date(),
    reimbursementHistory: [
      ...(prev.reimbursementHistory || []),
      {
        status: 'pending_payment',
        note: `Employee submitted clarification: ${responseNote}`,
        actorId: requester._id,
        createdAt: new Date()
      }
    ]
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: requester._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'expense_info_submitted',
    description: `${requester.name} submitted requested expense information for "${request.title}".`,
    metadata: { responseNote }
  });

  const financeMembers = await Membership.find({
    organizationId,
    status: 'active',
    capabilities: 'finance',
    userId: { $ne: requester._id }
  })
    .select('userId')
    .lean();

  await Promise.all(
    financeMembers.map((fm) =>
      createNotification({
        organizationId,
        recipientId: fm.userId,
        type: 'expense_info_submitted',
        title: 'Expense clarification submitted',
        message: `${requester.name} responded on "${request.title}". Ready for reimbursement review.`,
        relatedRequestId: request._id
      })
    )
  );

  return Request.findById(request._id)
    .populate('requesterId', 'name email jobTitle')
    .lean();
}

export async function processExpenseReimbursement({
  organizationId,
  requestId,
  actor,
  reimbursementStatus,
  transactionReference = '',
  paymentDate = null,
  note = ''
}) {
  const request = await Request.findOne({
    _id: requestId,
    organizationId,
    requestType: 'expense'
  });

  if (!request) {
    throw new ApiError(404, 'Expense request not found');
  }

  if (String(request.requesterId) === String(actor._id)) {
    throw new ApiError(403, 'Finance users cannot reimburse their own expense requests');
  }

  if (request.status !== 'approved') {
    throw new ApiError(400, 'An expense must be approved before reimbursement processing can occur');
  }

  const currentReimbStatus = request.expenseLifecycle?.reimbursementStatus || 'not_eligible';
  if (currentReimbStatus === 'paid') {
    throw new ApiError(409, 'This expense has already been marked as paid');
  }

  if (reimbursementStatus === 'paid' && String(transactionReference).trim().length < 3) {
    throw new ApiError(400, 'Transaction reference is required when marking reimbursement as paid');
  }

  const resolvedPaymentDate =
    reimbursementStatus === 'paid'
      ? paymentDate
        ? new Date(paymentDate)
        : new Date()
      : paymentDate
      ? new Date(paymentDate)
      : request.expenseLifecycle?.paymentDate || null;

  const prev = request.expenseLifecycle || {};
  request.expenseLifecycle = {
    ...prev,
    approvalStatus: 'approved',
    reimbursementStatus,
    financeQueueStatus: reimbursementStatus === 'paid' ? 'completed' : 'in_review',
    transactionReference:
      reimbursementStatus === 'paid'
        ? String(transactionReference).trim()
        : transactionReference
        ? String(transactionReference).trim()
        : prev.transactionReference || null,
    paymentDate: resolvedPaymentDate,
    processedBy: actor._id,
    processedAt: new Date(),
    reimbursementHistory: [
      ...(prev.reimbursementHistory || []),
      {
        status: reimbursementStatus,
        note: note || `Reimbursement status updated to ${reimbursementStatus}`,
        transactionReference: transactionReference ? String(transactionReference).trim() : null,
        actorId: actor._id,
        createdAt: new Date()
      }
    ]
  };
  await request.save();

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: request.executionId,
    eventType: 'reimbursement_updated',
    description: `${actor.name} updated reimbursement to "${reimbursementStatus}"${
      transactionReference ? ` (Ref: ${transactionReference})` : ''
    }.`,
    metadata: {
      reimbursementStatus,
      transactionReference: transactionReference || null,
      paymentDate: resolvedPaymentDate
    }
  });

  await createNotification({
    organizationId,
    recipientId: request.requesterId,
    type: reimbursementStatus === 'paid' ? 'reimbursement_paid' : 'reimbursement_updated',
    title:
      reimbursementStatus === 'paid'
        ? 'Expense reimbursement paid'
        : 'Expense reimbursement status updated',
    message:
      reimbursementStatus === 'paid'
        ? `Your expense "${request.title}" has been paid (Ref: ${transactionReference}).`
        : `Reimbursement status for "${request.title}" is now ${reimbursementStatus.replace(/_/g, ' ')}.`,
    relatedRequestId: request._id
  });

  return Request.findById(request._id)
    .populate('requesterId', 'name email jobTitle')
    .populate('expenseLifecycle.processedBy', 'name email')
    .lean();
}
