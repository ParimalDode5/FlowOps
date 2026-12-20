import env from '../config/environment.js';
import { COOKIE_NAME } from '../middleware/authenticate.js';
import { CSRF_COOKIE_NAME, setCsrfCookie, clearCsrfCookie } from '../middleware/csrf.js';
import asyncHandler from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { registerUser, loginUser, updateUserProfile } from '../services/auth.service.js';

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

export const getCsrfToken = asyncHandler(async (req, res) => {
  const existing = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfToken = setCsrfCookie(res, existing || undefined);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'CSRF token issued',
    data: { csrfToken }
  });
});

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.body);
  setAuthCookie(res, result.token);
  setCsrfCookie(res);

  return sendSuccess(res, {
    statusCode: 201,
    message: 'Account registered successfully',
    data: {
      user: result.user,
      organization: result.organization,
      membership: result.membership
    }
  });
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser(req.body);
  setAuthCookie(res, result.token);
  setCsrfCookie(res);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Logged in successfully',
    data: {
      user: result.user,
      organization: result.organization,
      membership: result.membership
    }
  });
});

export const logout = asyncHandler(async (_req, res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/'
  });
  clearCsrfCookie(res);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Logged out successfully',
    data: null
  });
});

export const me = asyncHandler(async (req, res) => {
  const existingCsrf = req.cookies?.[CSRF_COOKIE_NAME];
  setCsrfCookie(res, existingCsrf || undefined);

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Authenticated user retrieved',
    data: {
      user: {
        _id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        jobTitle: req.user.jobTitle,
        lastLoginAt: req.user.lastLoginAt
      },
      organization: req.organization,
      membership: req.membership
    }
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const updated = await updateUserProfile({
    userId: req.user._id,
    name: req.body.name,
    jobTitle: req.body.jobTitle
  });

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Profile updated successfully',
    data: { user: updated }
  });
});
