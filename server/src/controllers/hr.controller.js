import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  listCompanyLeaveRequests,
  getEmployeeLeaveHistory,
  getLeavePolicy,
  updateLeavePolicy,
  getHrLeaveAnalytics
} from '../services/hr.service.js';

export const getLeaveRequests = asyncHandler(async (req, res) => {
  const requests = await listCompanyLeaveRequests({
    organizationId: req.organization._id,
    employeeId: req.query.employeeId,
    leaveType: req.query.leaveType,
    status: req.query.status,
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
    search: req.query.search
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Company leave requests retrieved',
    data: { requests }
  });
});

export const getEmployeeHistory = asyncHandler(async (req, res) => {
  const history = await getEmployeeLeaveHistory({
    organizationId: req.organization._id,
    employeeId: req.params.userId
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Employee leave history retrieved',
    data: history
  });
});

export const fetchLeavePolicy = asyncHandler(async (req, res) => {
  const workflow = await getLeavePolicy(req.organization._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Leave policy retrieved',
    data: { workflow }
  });
});

export const saveLeavePolicy = asyncHandler(async (req, res) => {
  const workflow = await updateLeavePolicy({
    organizationId: req.organization._id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Leave policy updated successfully',
    data: { workflow }
  });
});

export const getLeaveAnalytics = asyncHandler(async (req, res) => {
  const analytics = await getHrLeaveAnalytics(req.organization._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'HR leave analytics retrieved',
    data: analytics
  });
});
