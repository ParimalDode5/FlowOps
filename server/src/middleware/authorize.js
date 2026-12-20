import ApiError from '../utils/ApiError.js';

export function hasCapability(membership, capability) {
  return Array.isArray(membership?.capabilities) && membership.capabilities.includes(capability);
}

/**
 * Enforces role-based access control using the verified membership role loaded by authenticate().
 */
export function authorize(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.membership) {
      return next(new ApiError(401, 'Authentication required'));
    }

    if (!allowedRoles.includes(req.membership.role)) {
      return next(new ApiError(403, 'You are not authorized to perform this action'));
    }

    return next();
  };
}

/**
 * Enforces scoped operational capabilities (e.g., finance, procurement) on active memberships.
 */
export function authorizeCapabilities(...allowedCapabilities) {
  return function capabilityGuard(req, _res, next) {
    if (!req.membership) {
      return next(new ApiError(401, 'Authentication required'));
    }

    const granted = allowedCapabilities.some((cap) => hasCapability(req.membership, cap));
    if (!granted) {
      return next(
        new ApiError(
          403,
          `Required operational capability (${allowedCapabilities.join(' or ')}) is not assigned to your account`
        )
      );
    }

    return next();
  };
}

export function authorizeRolesOrCapabilities({ roles = [], capabilities = [] } = {}) {
  return function mixedGuard(req, _res, next) {
    if (!req.membership) {
      return next(new ApiError(401, 'Authentication required'));
    }

    const roleOk = roles.includes(req.membership.role);
    const capOk = capabilities.some((cap) => hasCapability(req.membership, cap));
    if (!roleOk && !capOk) {
      return next(new ApiError(403, 'You are not authorized to perform this action'));
    }

    return next();
  };
}

export default authorize;
