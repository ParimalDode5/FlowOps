import crypto from 'crypto';
import env from '../../config/environment.js';
import LocalStorageProvider from './providers/LocalStorageProvider.js';
import S3StorageProvider from './providers/S3StorageProvider.js';
import ApiError from '../../utils/ApiError.js';

let activeProviderOverride = null;

function buildConfiguredProvider() {
  if (activeProviderOverride) return activeProviderOverride;

  if (env.storageProvider === 's3') {
    return new S3StorageProvider({
      region: env.aws.region,
      bucket: env.aws.s3Bucket,
      accessKeyId: env.aws.accessKeyId,
      secretAccessKey: env.aws.secretAccessKey,
      presignExpiresSeconds: env.aws.presignExpiresSeconds
    });
  }

  return new LocalStorageProvider();
}

export function setStorageProviderForTest(provider) {
  activeProviderOverride = provider;
}

export function getActiveStorageProvider() {
  return buildConfiguredProvider();
}

export function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function buildOrganizationObjectKey({ organizationId, requestId }) {
  const randomObjectId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
  return `organizations/${String(organizationId)}/requests/${String(requestId)}/${randomObjectId}`;
}

export function getProviderForMetadata(attachment) {
  if (activeProviderOverride) {
    return activeProviderOverride;
  }
  if (attachment?.storageProvider === 's3') {
    return new S3StorageProvider({
      region: env.aws.region,
      bucket: attachment.bucket || env.aws.s3Bucket,
      accessKeyId: env.aws.accessKeyId,
      secretAccessKey: env.aws.secretAccessKey,
      presignExpiresSeconds: env.aws.presignExpiresSeconds
    });
  }
  if (attachment?.storageProvider === 'local' || attachment?.storedName) {
    return new LocalStorageProvider();
  }
  return buildConfiguredProvider();
}

/**
 * High-level organization-scoped object storage facade.
 */
export const StorageService = {
  buildObjectKey: buildOrganizationObjectKey,
  computeChecksum: computeSha256,

  async uploadRequestAttachment({
    organizationId,
    requestId,
    uploadedBy,
    buffer,
    originalFilename,
    contentType,
    documentCategory = 'general'
  }) {
    if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw new ApiError(400, 'Attachment payload cannot be empty');
    }

    const provider = getActiveStorageProvider();
    const objectKey = buildOrganizationObjectKey({ organizationId, requestId });
    const checksum = computeSha256(buffer);

    const stored = await provider.upload({
      objectKey,
      buffer,
      contentType,
      metadata: {
        organizationid: String(organizationId),
        requestid: String(requestId),
        documentcategory: String(documentCategory),
        sha256: checksum
      }
    });

    return {
      storageProvider: stored.storageProvider,
      bucket: stored.bucket,
      objectKey: stored.objectKey,
      originalFilename,
      originalName: originalFilename,
      contentType,
      mimeType: contentType,
      fileSize: buffer.length,
      size: buffer.length,
      checksum,
      organizationId,
      requestId,
      uploadedBy,
      documentCategory,
      createdAt: new Date(),
      url: `/api/requests/${String(requestId)}/attachment`
    };
  },

  async downloadAttachment(attachment) {
    const provider = getProviderForMetadata(attachment);
    return provider.download({
      objectKey: attachment.objectKey || attachment.storedName,
      storedName: attachment.storedName
    });
  },

  async getSignedDownloadUrl(attachment, expiresInSeconds) {
    const provider = getProviderForMetadata(attachment);
    if (provider.name !== 's3') {
      return null;
    }
    return provider.getSignedDownloadUrl({
      objectKey: attachment.objectKey,
      originalFilename: attachment.originalFilename || attachment.originalName,
      contentType: attachment.contentType || attachment.mimeType,
      expiresInSeconds
    });
  },

  async deleteAttachment(attachment) {
    if (!attachment?.objectKey && !attachment?.storedName) return;
    const provider = getProviderForMetadata(attachment);
    await provider.delete({ objectKey: attachment.objectKey || attachment.storedName });
  },

  async headAttachment(attachment) {
    const provider = getProviderForMetadata(attachment);
    return provider.headObject({
      objectKey: attachment.objectKey || attachment.storedName,
      storedName: attachment.storedName
    });
  },

  async exists(attachment) {
    const provider = getProviderForMetadata(attachment);
    return provider.exists({
      objectKey: attachment.objectKey || attachment.storedName,
      storedName: attachment.storedName
    });
  }
};

export default StorageService;
