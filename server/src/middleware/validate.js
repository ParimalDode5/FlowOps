import ApiError from '../utils/ApiError.js';

/**
 * Validates request body, query, or params using a Zod schema.
 */
export function validate(schema, source = 'body') {
  return function validationMiddleware(req, res, next) {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const formatted = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || source,
        message: issue.message
      }));
      return next(new ApiError(400, formatted[0]?.message || 'Validation failed', formatted));
    }
    req[source] = result.data;
    return next();
  };
}

export default validate;
