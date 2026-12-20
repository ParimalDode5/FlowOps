import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent,
  extractCookieValue
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';
import Request from '../src/models/Request.js';
import { setStorageProviderForTest } from '../src/services/storage/StorageService.js';
import { LEGACY_RECEIPTS_DIR } from '../src/services/storage/providers/LocalStorageProvider.js';
import { migrateLocalAttachmentsToS3 } from '../src/seed/migrateAttachmentsToS3.js';

function createMockS3Provider({ failUpload = false } = {}) {
  const objects = new Map();
  return {
    name: 's3',
    bucket: 'flowops-private-test-bucket',
    objects,
    async upload({ objectKey, buffer, contentType, metadata = {} }) {
      if (failUpload) {
        throw new Error('Simulated S3 PutObject failure');
      }
      objects.set(objectKey, { buffer: Buffer.from(buffer), contentType, metadata });
      return {
        storageProvider: 's3',
        bucket: 'flowops-private-test-bucket',
        objectKey,
        fileSize: buffer.length
      };
    },
    async download({ objectKey }) {
      const entry = objects.get(objectKey);
      if (!entry) {
        const err = new Error('NoSuchKey');
        err.name = 'NoSuchKey';
        throw err;
      }
      return { buffer: entry.buffer, contentType: entry.contentType, fileSize: entry.buffer.length };
    },
    async getSignedDownloadUrl({ objectKey, originalFilename, expiresInSeconds = 90 }) {
      const ttl = Math.min(Math.max(Number(expiresInSeconds) || 90, 60), 120);
      return {
        url: `https://flowops-private-test-bucket.s3.ap-south-1.amazonaws.com/${encodeURIComponent(objectKey)}?X-Amz-Expires=${ttl}&filename=${encodeURIComponent(originalFilename || 'file')}`,
        expiresInSeconds: ttl
      };
    },
    async delete({ objectKey }) {
      objects.delete(objectKey);
    },
    async headObject({ objectKey }) {
      const entry = objects.get(objectKey);
      if (!entry) return null;
      return {
        exists: true,
        fileSize: entry.buffer.length,
        contentType: entry.contentType,
        checksum: entry.metadata?.sha256 || null,
        serverSideEncryption: 'AES256'
      };
    },
    async exists({ objectKey }) {
      return objects.has(objectKey);
    }
  };
}

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

describe('Phase 1 — Private S3 Storage Abstraction & Local-to-S3 Migration', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    setStorageProviderForTest(null);
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    await seedDemoData();
  });

  afterEach(() => {
    setStorageProviderForTest(null);
  });

  it('persists private S3 metadata, generates short-lived signed URLs, and blocks unauthorized/cross-org access', async () => {
    const mockS3 = createMockS3Provider();
    setStorageProviderForTest(mockS3);

    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const hr = await createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD);

    // Valid expense receipt upload to mocked S3
    const expRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Airport Taxi',
          expenseCategory: 'travel',
          amount: 1200,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Taxi ride to client office'
        })
      )
      .attach('receipt', VALID_PNG, { filename: 'taxi-receipt.png', contentType: 'image/png' });

    expect(expRes.status).toBe(201);
    const reqId = expRes.body.data.request._id;
    const savedReq = await Request.findById(reqId).lean();
    expect(savedReq.attachment.storageProvider).toBe('s3');
    expect(savedReq.attachment.bucket).toBe('flowops-private-test-bucket');
    expect(savedReq.attachment.objectKey).toMatch(
      new RegExp(`^organizations/${emp.data.organization._id}/requests/${reqId}/[0-9a-f-]+$`)
    );
    expect(savedReq.attachment.objectKey).not.toContain('taxi-receipt');
    expect(savedReq.attachment.originalFilename).toBe('taxi-receipt.png');
    expect(savedReq.attachment.contentType).toBe('image/png');
    expect(savedReq.attachment.fileSize).toBe(VALID_PNG.length);
    expect(savedReq.attachment.checksum).toBe(crypto.createHash('sha256').update(VALID_PNG).digest('hex'));
    expect(savedReq.attachment.documentCategory).toBe('expense_receipt');
    expect(String(savedReq.attachment.uploadedBy)).toBe(String(emp.data.user._id));
    expect(savedReq.attachment.url).not.toMatch(/^https?:\/\//);

    // Authorized signed URL (60-120s TTL)
    const urlRes = await mgr.agent.get(`/api/requests/${reqId}/attachment/url`);
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.data.storageProvider).toBe('s3');
    expect(urlRes.body.data.expiresInSeconds).toBeGreaterThanOrEqual(60);
    expect(urlRes.body.data.expiresInSeconds).toBeLessThanOrEqual(120);
    expect(urlRes.body.data.downloadUrl).toContain('X-Amz-Expires=');

    // Cross-organization user denied
    const orgB = request.agent(app);
    await orgB.post('/api/auth/register').send({
      name: 'Other Org Owner',
      email: 'otherorg@example.com',
      password: 'Password@123',
      organizationName: 'Other Org LLC'
    });
    const crossUrl = await orgB.get(`/api/requests/${reqId}/attachment/url`);
    expect(crossUrl.status).toBe(404);

    // Unrelated leave medical document: Admin is denied while HR & requester succeed
    const leaveRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'sick',
          startDate: '2026-12-26',
          endDate: '2026-12-27',
          reason: 'Clinic visit'
        })
      )
      .attach('attachment', VALID_PDF, { filename: 'medical.pdf', contentType: 'application/pdf' });
    expect(leaveRes.status).toBe(201);
    const leaveReqId = leaveRes.body.data.request._id;

    const adminDenied = await admin.agent.get(`/api/requests/${leaveReqId}/attachment/url`);
    expect(adminDenied.status).toBe(403);
    const hrAllowed = await hr.agent.get(`/api/requests/${leaveReqId}/attachment/url`);
    expect(hrAllowed.status).toBe(200);
    expect(hrAllowed.body.data.storageProvider).toBe('s3');

    // Spoofed file signature rejected without creating request
    const beforeCount = await Request.countDocuments();
    const badFileRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Spoofed PDF',
          expenseCategory: 'other',
          amount: 500,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Invalid attachment bytes'
        })
      )
      .attach('receipt', Buffer.from('NOT_A_REAL_PDF'), { filename: 'fake.pdf', contentType: 'application/pdf' });
    expect(badFileRes.status).toBe(400);
    expect(await Request.countDocuments()).toBe(beforeCount);
  });

  it('does not persist broken request metadata when S3 upload fails', async () => {
    setStorageProviderForTest(createMockS3Provider({ failUpload: true }));
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const beforeCount = await Request.countDocuments();

    const failRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Failed S3 Receipt',
          expenseCategory: 'travel',
          amount: 900,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Should rollback cleanly on storage failure'
        })
      )
      .attach('receipt', VALID_PNG, { filename: 'receipt.png', contentType: 'image/png' });

    expect(failRes.status).toBe(500);
    expect(await Request.countDocuments()).toBe(beforeCount);
  });

  it('supports dry-run and idempotent local-to-S3 attachment migration without deleting local files', async () => {
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const mockS3 = createMockS3Provider();

    fs.mkdirSync(LEGACY_RECEIPTS_DIR, { recursive: true });
    const legacyFilename = `test-legacy-${Date.now()}.png`;
    const legacyPath = path.join(LEGACY_RECEIPTS_DIR, legacyFilename);
    fs.writeFileSync(legacyPath, VALID_PNG);

    try {
      const legacyReq = await Request.create({
        organizationId: emp.data.organization._id,
        requesterId: emp.data.user._id,
        workflowId: emp.data.organization._id, // dummy ref for test doc
        requestType: 'expense',
        title: 'Legacy Local Receipt',
        status: 'approved',
        payload: { expenseTitle: 'Legacy', amount: 500 },
        attachment: {
          storageProvider: 'local',
          originalName: 'legacy-receipt.png',
          storedName: legacyFilename,
          mimeType: 'image/png',
          size: VALID_PNG.length
        }
      });

      // Dry-run simulates without mutating DB or S3
      const dryReport = await migrateLocalAttachmentsToS3({
        dryRun: true,
        provider: mockS3,
        organizationId: emp.data.organization._id
      });
      expect(dryReport.dryRun).toBe(true);
      expect(dryReport.migrated).toBe(1);
      expect(mockS3.objects.size).toBe(0);
      expect((await Request.findById(legacyReq._id).lean()).attachment.storageProvider).toBe('local');
      expect(fs.existsSync(legacyPath)).toBe(true);

      // Live migration uploads, verifies head, updates metadata, preserves local file
      const liveReport = await migrateLocalAttachmentsToS3({
        dryRun: false,
        provider: mockS3,
        organizationId: emp.data.organization._id
      });
      expect(liveReport.migrated).toBe(1);
      expect(liveReport.failed).toBe(0);
      const updated = await Request.findById(legacyReq._id).lean();
      expect(updated.attachment.storageProvider).toBe('s3');
      expect(updated.attachment.bucket).toBe('flowops-private-test-bucket');
      expect(updated.attachment.checksum).toBe(crypto.createHash('sha256').update(VALID_PNG).digest('hex'));
      expect(fs.existsSync(legacyPath)).toBe(true);

      // Second run is idempotent
      const secondRun = await migrateLocalAttachmentsToS3({
        dryRun: false,
        provider: mockS3,
        organizationId: emp.data.organization._id
      });
      expect(secondRun.migrated).toBe(0);
      expect(secondRun.skipped).toBe(1);
    } finally {
      if (fs.existsSync(legacyPath)) {
        fs.unlinkSync(legacyPath);
      }
    }
  });
});
