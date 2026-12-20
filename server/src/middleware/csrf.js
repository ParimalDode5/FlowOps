import crypto from 'crypto';
import env from '../config/environment.js';
import ApiError from '../utils/ApiError.js';

export const CSRF_COOKIE_NAME = 'flowops_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
const AUTH_COOKIE_NAME = 'flowops_token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function generateCsrfToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function setCsrfCookie(res, token = generateCsrfToken()) {
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.setHeader('X-CSRF-Token', token);
  return token;
}

export function clearCsrfCookie(res) {
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/'
  });
}

function tokensMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Enforces CSRF protection for cookie-authenticated state-changing requests
 * via Origin verification and double-submit CSRF cookie/header validation.
 */
export function verifyCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Verify Origin header when sent by browsers on CORS / fetch mutations
  const origin = req.headers.origin;
  if (origin && origin !== env.clientUrl) {
    return next(new ApiError(403, 'Cross-origin state-changing request rejected'));
  }

  // Enforce double-submit CSRF token for any cookie-authenticated session
  const hasAuthCookie = Boolean(req.cookies?.[AUTH_COOKIE_NAME]);
  if (!hasAuthCookie) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.headers[CSRF_HEADER_NAME];

  if (!tokensMatch(cookieToken, headerToken)) {
    return next(new ApiError(403, 'Invalid or missing CSRF token'));
  }

  return next();
}
