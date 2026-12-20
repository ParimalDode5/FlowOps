import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import Request from '../models/Request.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Idempotent, dry-run-capable compatibility helper for pre-Phase-2 expense records
 * lacking an initialized `expenseLifecycle` subdocument.
 *
 * Rules:
 * - Never marks legacy expenses as `paid`.
 * - Leaves `rejected`, `cancelled`, and `failed` requests untouched.
 * - Preserves `in_review` / `pending` expenses as `not_eligible` (never `pending_payment` or `paid`).
 * - Queues legacy `approved` expenses without `expenseLifecycle` as `pending_payment` (never `paid`).
 */
export async function migrateLegacyExpenses({ dryRun = true, organizationId = null } = {}) {
  const query = {
    requestType: 'expense',
    $or: [{ expenseLifecycle: { $exists: false } }, { expenseLifecycle: null }]
  };
  if (organizationId) {
    query.organizationId = organizationId;
  }

  const candidates = await Request.find(query);
  const report = {
    dryRun: Boolean(dryRun),
    scanned: candidates.length,
    inReviewPrepared: 0,
    approvedQueued: 0,
    skippedTerminal: 0,
    details: []
  };

  for (const reqDoc of candidates) {
    if (['rejected', 'cancelled', 'failed'].includes(reqDoc.status)) {
      report.skippedTerminal += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: reqDoc.status,
        action: 'skipped_terminal'
      });
      continue;
    }

    if (reqDoc.status === 'approved') {
      const nextLifecycle = {
        approvalStatus: 'approved',
        reimbursementStatus: 'pending_payment',
        financeQueueStatus: 'queued',
        reimbursementHistory: [
          {
            status: 'pending_payment',
            note: 'Backfilled legacy approved expense into Finance reimbursement queue.',
            actorId: reqDoc.requesterId,
            createdAt: new Date()
          }
        ]
      };
      report.approvedQueued += 1;
      report.details.push({
        requestId: String(reqDoc._id),
        status: reqDoc.status,
        action: dryRun ? 'would_queue_for_finance' : 'queued_for_finance'
      });
      if (!dryRun) {
        reqDoc.expenseLifecycle = nextLifecycle;
        await reqDoc.save();
      }
      continue;
    }

    // pending / in_review legacy expenses stay in review and are NOT marked pending_payment or paid
    const nextLifecycle = {
      approvalStatus: reqDoc.status === 'in_review' ? 'waiting_for_approval' : 'submitted',
      reimbursementStatus: 'not_eligible',
      financeQueueStatus: 'none',
      reimbursementHistory: []
    };
    report.inReviewPrepared += 1;
    report.details.push({
      requestId: String(reqDoc._id),
      status: reqDoc.status,
      action: dryRun ? 'would_initialize_in_review' : 'initialized_in_review'
    });
    if (!dryRun) {
      reqDoc.expenseLifecycle = nextLifecycle;
      await reqDoc.save();
    }
  }

  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  const dryRun = !process.argv.includes('--apply');
  connectDatabase()
    .then(() => migrateLegacyExpenses({ dryRun }))
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('[migrateLegacyExpenses] Failed:', err.message);
      process.exit(1);
    });
}
