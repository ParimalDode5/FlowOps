import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getProcurementDashboard,
  listProcurementPurchases,
  addSupplierQuotation,
  selectRecommendedSupplier,
  createPurchaseOrder,
  recordPurchaseDelivery,
  closeCompletedPurchase
} from '../services/procurement.service.js';

export const getDashboard = asyncHandler(async (req, res) => {
  const data = await getProcurementDashboard({ organizationId: req.organization._id });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Procurement dashboard metrics retrieved',
    data
  });
});

export const getPurchases = asyncHandler(async (req, res) => {
  const purchases = await listProcurementPurchases({
    organizationId: req.organization._id,
    procurementStatus: req.query.procurementStatus,
    approvalStatus: req.query.approvalStatus,
    search: req.query.search
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Procurement purchases retrieved',
    data: { purchases }
  });
});

export const postQuotation = asyncHandler(async (req, res) => {
  const request = await addSupplierQuotation({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    quotation: req.body,
    uploadedFile: req.file || null
  });
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Supplier quotation recorded',
    data: { request }
  });
});

export const postSelectSupplier = asyncHandler(async (req, res) => {
  const request = await selectRecommendedSupplier({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    ...req.body
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Recommended supplier selected',
    data: { request }
  });
});

export const postPurchaseOrder = asyncHandler(async (req, res) => {
  const request = await createPurchaseOrder({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    ...req.body,
    uploadedFile: req.file || null
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Purchase order recorded',
    data: { request }
  });
});

export const postDelivery = asyncHandler(async (req, res) => {
  const request = await recordPurchaseDelivery({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    ...req.body,
    uploadedFile: req.file || null
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Purchase delivery recorded',
    data: { request }
  });
});

export const postClosePurchase = asyncHandler(async (req, res) => {
  const request = await closeCompletedPurchase({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    procurementNotes: req.body.procurementNotes
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Purchase closed successfully',
    data: { request }
  });
});
