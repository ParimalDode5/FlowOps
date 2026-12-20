import jwt from 'jsonwebtoken';
import env from '../config/environment.js';
import User from '../models/User.js';
import Membership from '../models/Membership.js';
import Organization from '../models/Organization.js';
import ApiError from '../utils/ApiError.js';
import asyncHandler from '../utils/asyncHandler.js';

export const COOKIE_NAME = 'flowops_token';

async function loadAuthContext(req) {
  const token = req.cookies?.[COOKIE_NAME];

  if (!token) {
    throw new ApiError(401, 'Authentication required');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Invalid or expired authentication token');
  }

  const user = await User.findById(decoded.userId).lean();
  if (!user || !user.isActive) {
    throw new ApiError(401, 'Authenticated user account is inactive or missing');
  }

  const membershipFilter = {
    userId: user._id,
    status: 'active'
  };
  if (decoded.organizationId) {
    membershipFilter.organizationId = decoded.organizationId;
  }

  const membership = await Membership.findOne(membershipFilter).sort({ createdAt: 1 }).lean();
  const organization = membership
    ? await Organization.findById(membership.organizationId).lean()
    : null;

  req.user = user;
  req.membership = membership || null;
  req.organization = organization || null;
}

export const authenticateUserOnly = asyncHandler(async (req, _res, next) => {
  await loadAuthContext(req);
  next();
});

/**
 * Authenticates requests from the HttpOnly session cookie and guarantees active organization membership.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  await loadAuthContext(req);

  if (!req.membership || !req.organization) {
    throw new ApiError(403, 'User does not have an active organization membership');
  }

  next();
});
