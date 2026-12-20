import multer from 'multer';
import path from 'path';
import fs from 'fs';
import ApiError from '../utils/ApiError.js';

// Legacy directory preserved exclusively for backward-compatible local attachment migration.
const uploadDir = path.resolve(process.cwd(), 'storage', 'receipts');

const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf']);
const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
    return cb(new ApiError(400, 'Only PDF, JPG, JPEG, PNG, and WEBP files up to 5 MB are permitted'));
  }
  return cb(null, true);
}

export const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max
    files: 1
  }
});

// Accept either "attachment" (leave/purchase/general) or "receipt" (expense) field name
export const requestAttachmentMiddleware = attachmentUpload.fields([
  { name: 'attachment', maxCount: 1 },
  { name: 'receipt', maxCount: 1 }
]);

export const singleAttachmentMiddleware = attachmentUpload.single('attachment');

/**
 * Verifies magic bytes on an in-memory Buffer so spoofed extensions or Content-Type headers are rejected.
 */
export function verifyUploadedBuffer(buffer, ext) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 4) {
    return false;
  }

  if (ext === '.pdf') {
    return buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (ext === '.png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Verifies magic bytes on either a Buffer or a file path on disk.
 */
export function verifyUploadedAttachmentFile(filePathOrBuffer, ext) {
  if (Buffer.isBuffer(filePathOrBuffer)) {
    return verifyUploadedBuffer(filePathOrBuffer, ext);
  }
  const fd = fs.openSync(filePathOrBuffer, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);
    return verifyUploadedBuffer(buffer.subarray(0, bytesRead), ext);
  } finally {
    fs.closeSync(fd);
  }
}

export { uploadDir };
