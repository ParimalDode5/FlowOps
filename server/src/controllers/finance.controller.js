import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getFinanceDashboard,
  listFinanceExpenses,
  reviewExpenseCompliance,
  requestAdditionalExpenseInfo,
  processExpenseReimbursement
} from '../services/finance.service.js';

export const getDashboard = asyncHandler(async (req, res) => {
  const data = await getFinanceDashboard({ organizationId: req.organization._id });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Finance dashboard metrics retrieved',
    data
  });
});

export const getExpenses = asyncHandler(async (req, res) => {
  const expenses = await listFinanceExpenses({
    organizationId: req.organization._id,
    reimbursementStatus: req.query.reimbursementStatus,
    approvalStatus: req.query.approvalStatus,
    search: req.query.search
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Finance expense queue retrieved',
    data: { expenses }
  });
});

export const reviewExpense = asyncHandler(async (req, res) => {
  const request = await reviewExpenseCompliance({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    ...req.body
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Finance review updated',
    data: { request }
  });
});

export const requestExpenseInfo = asyncHandler(async (req, res) => {
  const request = await requestAdditionalExpenseInfo({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    message: req.body.message
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Additional information requested from requester',
    data: { request }
  });
});

export const reimburseExpense = asyncHandler(async (req, res) => {
  const request = await processExpenseReimbursement({
    organizationId: req.organization._id,
    requestId: req.params.id,
    actor: req.user,
    ...req.body
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Reimbursement updated successfully',
    data: { request }
  });
});
