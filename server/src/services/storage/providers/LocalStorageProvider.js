import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import ApiError from '../../../utils/ApiError.js';

const DEFAULT_PRIVATE_ROOT = path.resolve(process.cwd(), 'storage', 'private');
const LEGACY_RECEIPTS_DIR = path.resolve(process.cwd(), 'storage', 'receipts');

export class LocalStorageProvider {
  constructor(rootDir = DEFAULT_PRIVATE_ROOT) {
    this.name = 'local';
    this.rootDir = path.resolve(rootDir);
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
  }

  _resolveSafeKey(objectKey) {
    const cleaned = String(objectKey || '')
      .replace(/^\/+/, '')
      .replace(/\\/g, '/');
    if (!cleaned || cleaned.includes('..')) {
      throw new ApiError(403, 'Invalid object storage key');
    }
    const target = path.resolve(this.rootDir, cleaned);
    if (!target.startsWith(this.rootDir + path.sep) && target !== this.rootDir) {
      throw new ApiError(403, 'Unsafe storage path');
    }
    return target;
  }

  _resolveLegacyFile(storedName) {
    if (!storedName) return null;
    const base = path.basename(storedName);
    const candidate = path.resolve(LEGACY_RECEIPTS_DIR, base);
    if (!candidate.startsWith(LEGACY_RECEIPTS_DIR + path.sep)) return null;
    return fs.existsSync(candidate) ? candidate : null;
  }

  async upload({ objectKey, buffer }) {
    const targetPath = this._resolveSafeKey(objectKey);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, buffer);
    return {
      storageProvider: 'local',
      bucket: 'local-private',
      objectKey,
      fileSize: buffer.length
    };
  }

  async download({ objectKey, storedName }) {
    const targetPath = this._resolveSafeKey(objectKey);
    const resolvedPath = fs.existsSync(targetPath)
      ? targetPath
      : this._resolveLegacyFile(storedName);

    if (!resolvedPath) {
      throw new ApiError(404, 'Attachment object could not be found');
    }

    const buffer = fs.readFileSync(resolvedPath);
    return {
      buffer,
      filePath: resolvedPath,
      fileSize: buffer.length
    };
  }

  async getSignedDownloadUrl() {
    // Local provider streams authenticated responses via Express instead of external presigned URLs.
    return null;
  }

  async delete({ objectKey }) {
    const targetPath = this._resolveSafeKey(objectKey);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }

  async headObject({ objectKey, storedName }) {
    const targetPath = this._resolveSafeKey(objectKey);
    const resolvedPath = fs.existsSync(targetPath)
      ? targetPath
      : this._resolveLegacyFile(storedName);

    if (!resolvedPath) {
      return null;
    }

    const stats = fs.statSync(resolvedPath);
    const buffer = fs.readFileSync(resolvedPath);
    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    return {
      exists: true,
      fileSize: stats.size,
      checksum
    };
  }

  async exists({ objectKey, storedName }) {
    const targetPath = this._resolveSafeKey(objectKey);
    if (fs.existsSync(targetPath)) return true;
    return Boolean(this._resolveLegacyFile(storedName));
  }
}

export { DEFAULT_PRIVATE_ROOT, LEGACY_RECEIPTS_DIR };
export default LocalStorageProvider;
