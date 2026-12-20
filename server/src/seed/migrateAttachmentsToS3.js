import fs from 'fs';
import path from 'path';
import Request from '../models/Request.js';
import {
  buildOrganizationObjectKey,
  computeSha256,
  getActiveStorageProvider
} from '../services/storage/StorageService.js';
import {
  DEFAULT_PRIVATE_ROOT,
  LEGACY_RECEIPTS_DIR
} from '../services/storage/providers/LocalStorageProvider.js';

function resolveLocalSourcePath(attachment) {
  if (attachment?.objectKey) {
    const cleaned = String(attachment.objectKey).replace(/^\/+/, '').replace(/\\/g, '/');
    if (!cleaned.includes('..')) {
      const candidate = path.resolve(DEFAULT_PRIVATE_ROOT, cleaned);
      if (candidate.startsWith(DEFAULT_PRIVATE_ROOT + path.sep) && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  if (attachment?.storedName) {
    const base = path.basename(attachment.storedName);
    const candidate = path.resolve(LEGACY_RECEIPTS_DIR, base);
    if (candidate.startsWith(LEGACY_RECEIPTS_DIR + path.sep) && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Idempotent local-to-S3 attachment migration utility.
 * Never deletes source files so local fallback and rollback remain completely safe.
 */
export async function migrateLocalAttachmentsToS3({
  dryRun = false,
  provider = getActiveStorageProvider(),
  organizationId = null
} = {}) {
  if (!dryRun && provider?.name !== 's3') {
    throw new Error('Active storage provider must be S3 for live migration (pass --dry-run to simulate).');
  }

  const query = {
    'attachment': { $ne: null },
    ...(organizationId ? { organizationId } : {})
  };

  const requests = await Request.find(query);
  const report = {
    dryRun,
    scanned: requests.length,
    migrated: 0,
    skipped: 0,
    failed: 0,
    details: []
  };

  for (const reqDoc of requests) {
    const att = reqDoc.attachment;
    if (!att) {
      report.skipped += 1;
      continue;
    }

    // Idempotency: already migrated to S3
    if (att.storageProvider === 's3' && att.objectKey) {
      if (dryRun || (await provider.exists({ objectKey: att.objectKey }))) {
        report.skipped += 1;
        report.details.push({
          requestId: String(reqDoc._id),
          status: 'skipped',
          reason: 'Already stored in S3'
        });
        continue;
      }
    }

    const sourcePath = resolveLocalSourcePath(att);
    if (!sourcePath) {
      report.failed += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: 'failed',
        reason: 'Local source file does not exist'
      });
      continue;
    }

    const buffer = fs.readFileSync(sourcePath);
    const checksum = computeSha256(buffer);
    const originalFilename =
      att.originalFilename || att.originalName || path.basename(sourcePath);
    const contentType =
      att.contentType || att.mimeType || 'application/octet-stream';
    const objectKey =
      att.objectKey && att.objectKey.startsWith(`organizations/${String(reqDoc.organizationId)}/`)
        ? att.objectKey
        : buildOrganizationObjectKey({
            organizationId: reqDoc.organizationId,
            requestId: reqDoc._id
          });

    if (dryRun) {
      report.migrated += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: 'would_migrate',
        sourcePath,
        targetObjectKey: objectKey,
        fileSize: buffer.length,
        checksum
      });
      continue;
    }

    try {
      const uploaded = await provider.upload({
        objectKey,
        buffer,
        contentType,
        metadata: {
          organizationid: String(reqDoc.organizationId),
          requestid: String(reqDoc._id),
          documentcategory: att.documentCategory || 'general',
          sha256: checksum
        }
      });

      const verified = await provider.headObject({ objectKey: uploaded.objectKey });
      if (
        !verified?.exists ||
        verified.fileSize !== buffer.length ||
        (verified.checksum && verified.checksum !== checksum)
      ) {
        throw new Error('Destination S3 verification failed (size or checksum mismatch)');
      }

      reqDoc.attachment = {
        storageProvider: 's3',
        bucket: uploaded.bucket,
        objectKey: uploaded.objectKey,
        originalFilename,
        originalName: originalFilename,
        storedName: att.storedName || null,
        contentType,
        mimeType: contentType,
        fileSize: buffer.length,
        size: buffer.length,
        checksum,
        organizationId: reqDoc.organizationId,
        requestId: reqDoc._id,
        uploadedBy: att.uploadedBy || reqDoc.requesterId,
        documentCategory: att.documentCategory || 'general',
        createdAt: att.createdAt || reqDoc.createdAt || new Date(),
        url: `/api/requests/${String(reqDoc._id)}/attachment`
      };

      await reqDoc.save();

      report.migrated += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: 'migrated',
        objectKey: uploaded.objectKey,
        fileSize: buffer.length,
        checksum
      });
    } catch (err) {
      // Never delete source file on failed upload
      report.failed += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: 'failed',
        sourcePath,
        reason: err.message
      });
    }
  }

  return report;
}

const isDirectExecution = process.argv[1] && process.argv[1].endsWith('migrateAttachmentsToS3.js');
if (isDirectExecution) {
  const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
  const dryRun = process.argv.includes('--dry-run');
  try {
    await connectDatabase();
    const report = await migrateLocalAttachmentsToS3({ dryRun });
    console.log('[migrate:s3] Migration report:', JSON.stringify(report, null, 2));
    await disconnectDatabase();
    process.exit(report.failed > 0 ? 1 : 0);
  } catch (err) {
    console.error('[migrate:s3] Fatal error:', err.message);
    process.exit(1);
  }
}
