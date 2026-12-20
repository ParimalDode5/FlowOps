import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  createOrganizationForUser,
  updateOrganization,
  transferOrganizationOwnership,
  deleteOrganizationWorkspace,
  listOrganizationMembers,
  addOrganizationMember,
  updateOrganizationMember
} from '../services/organization.service.js';
import { signAuthToken } from '../services/auth.service.js';
import { setAuthCookie } from './auth.controller.js';
import { COOKIE_NAME } from '../middleware/authenticate.js';
import { clearCsrfCookie } from '../middleware/csrf.js';
import env from '../config/environment.js';

export const createOrganization = asyncHandler(async (req, res) => {
  const { organization, membership } = await createOrganizationForUser({
    userId: req.user._id,
    ...req.body
  });

  const token = signAuthToken({
    userId: req.user._id,
    organizationId: organization._id
  });

  setAuthCookie(res, token);

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Organization created successfully',
    data: { organization, membership }
  });
});

export const getCurrentOrganization = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Current organization retrieved',
    data: { organization: req.organization }
  });
});

export const updateCurrentOrganization = asyncHandler(async (req, res) => {
  const organization = await updateOrganization({
    organizationId: req.organization._id,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Organization settings updated',
    data: { organization }
  });
});

export const transferOwnership = asyncHandler(async (req, res) => {
  const result = await transferOrganizationOwnership({
    organizationId: req.organization._id,
    currentOwnerId: req.user._id,
    newOwnerUserId: req.body.newOwnerUserId
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Workspace ownership transferred successfully',
    data: result
  });
});

export const deleteCurrentOrganization = asyncHandler(async (req, res) => {
  await deleteOrganizationWorkspace({ organizationId: req.organization._id });

  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/'
  });
  clearCsrfCookie(res);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Organization workspace deleted',
    data: { deleted: true }
  });
});

export const getMembers = asyncHandler(async (req, res) => {
  const members = await listOrganizationMembers(req.organization._id);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Organization members retrieved',
    data: { members }
  });
});

export const createMember = asyncHandler(async (req, res) => {
  const member = await addOrganizationMember({
    organizationId: req.organization._id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    ...req.body
  });

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Team member added successfully',
    data: { member }
  });
});

export const updateMember = asyncHandler(async (req, res) => {
  const member = await updateOrganizationMember({
    organizationId: req.organization._id,
    actorId: req.user._id,
    actorRole: req.membership.role,
    membershipId: req.params.membershipId,
    updates: req.body
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Team member updated successfully',
    data: { member }
  });
});
