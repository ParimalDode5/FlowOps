import multer from 'multer';
import ApiError from '../utils/ApiError.js';
import { sendError } from '../utils/ApiResponse.js';
import env from '../config/environment.js';

export function notFoundHandler(req, res) {
  return sendError(res, {
    statusCode: 404,
    message: `Route not found: ${req.method} ${req.originalUrl}`
  });
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof ApiError) {
    return sendError(res, {
      statusCode: err.statusCode,
      message: err.message,
      errors: err.errors
    });
  }

  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the 5 MB size limit'
        : err.message;
    return sendError(res, { statusCode: 400, message: msg });
  }

  if (err.name === 'ValidationError') {
    const errors = Object.values(err.errors || {}).map((e) => ({
      field: e.path,
      message: e.message
    }));
    return sendError(res, {
      statusCode: 400,
      message: errors[0]?.message || 'Database validation failed',
      errors
    });
  }

  if (err.name === 'CastError') {
    return sendError(res, {
      statusCode: 400,
      message: 'Invalid resource identifier format'
    });
  }

  if (err.code === 11000) {
    return sendError(res, {
      statusCode: 409,
      message: 'A record with this unique value already exists'
    });
  }

  if (!env.isTest) {
    console.error('[errorHandler]', err);
  }

  return sendError(res, {
    statusCode: 500,
    message: 'An unexpected internal error occurred'
  });
}
