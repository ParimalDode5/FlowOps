import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

describe('Phase 2 — Finance Capability & Expense Reimbursement Lifecycle', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    await seedDemoData();
  });

  it('separates approval from reimbursement, enforces Finance capability, and records full payout flow', async () => {
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Owner creates an active member with Finance capability
    const addFinRes = await owner.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Kiran Finance',
        email: 'finance_lead@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        capabilities: ['finance'],
        department: 'Finance',
        managerId: owner.data.user._id
      });
    expect(addFinRes.status).toBe(201);
    const financeAgent = await createAuthedAgent(app, 'finance_lead@flowops.demo', 'Password@123');

    // Users WITHOUT finance capability cannot access Finance endpoints (even Admin/Owner/Manager)
    for (const actor of [emp, mgr, admin, owner]) {
      const dashDenied = await actor.agent.get('/api/finance/dashboard');
      expect(dashDenied.status).toBe(403);
    }

    // Finance user cannot access Owner/Admin workspace settings or Leave medical docs
    const finWorkflowBlocked = await financeAgent.agent
      .post('/api/workflows/migrate')
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({});
    expect(finWorkflowBlocked.status).toBe(403);

    const leaveRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'sick',
          startDate: '2026-12-27',
          endDate: '2026-12-28',
          reason: 'Medical checkup'
        })
      )
      .attach('attachment', VALID_PDF, { filename: 'medical-note.pdf', contentType: 'application/pdf' });
    expect(leaveRes.status).toBe(201);
    const finMedBlocked = await financeAgent.agent.get(
      `/api/requests/${leaveRes.body.data.request._id}/attachment`
    );
    expect(finMedBlocked.status).toBe(403);

    // Employee submits ₹12,500 expense (requires Manager + Owner/Admin escalation before Finance queue)
    const expRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Annual Tech Summit Flight',
          expenseCategory: 'travel',
          amount: 12500,
          currency: 'INR',
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Round-trip flight for enterprise client summit',
          costCenter: 'Sales Ops'
        })
      )
      .attach('receipt', VALID_PNG, { filename: 'flight-ticket.png', contentType: 'image/png' });
    expect(expRes.status).toBe(201);
    const expId = expRes.body.data.request._id;
    expect(expRes.body.data.request.expenseLifecycle.reimbursementStatus).toBe('not_eligible');

    // Finance cannot reimburse before approvals finish
    const prematurePay = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/reimburse`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ reimbursementStatus: 'paid', transactionReference: 'UTR-PREMATURE' });
    expect(prematurePay.status).toBe(400);

    // Stage 1: Manager approves
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const stage1 = mgrTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(expId));
    expect((await mgr.agent.post(`/api/approvals/${stage1._id}/approve`).set('X-CSRF-Token', mgr.csrfToken).send({ comment: 'Approved by manager' })).status).toBe(200);

    // Stage 2: High-value threshold triggers Owner approval
    const ownerTasks = await owner.agent.get('/api/approvals/my-tasks?status=pending');
    const stage2 = ownerTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(expId));
    expect(stage2).toBeTruthy();
    expect((await owner.agent.post(`/api/approvals/${stage2._id}/approve`).set('X-CSRF-Token', owner.csrfToken).send({ comment: 'Budget approved' })).status).toBe(200);

    // Approved expense is now in Finance queue with Pending Payment (NOT Paid)
    const afterApproval = await emp.agent.get(`/api/requests/${expId}`);
    expect(afterApproval.body.data.request.status).toBe('approved');
    expect(afterApproval.body.data.request.expenseLifecycle.approvalStatus).toBe('approved');
    expect(afterApproval.body.data.request.expenseLifecycle.reimbursementStatus).toBe('pending_payment');
    expect(afterApproval.body.data.request.expenseLifecycle.financeQueueStatus).toBe('queued');

    // Finance can access the expense receipt
    const receiptRes = await financeAgent.agent.get(`/api/requests/${expId}/attachment`);
    expect(receiptRes.status).toBe(200);

    // Finance reviews compliance and requests additional information
    const reviewRes = await financeAgent.agent
      .patch(`/api/finance/expenses/${expId}/review`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ policyCompliant: true, financeNotes: 'Ticket verified, need boarding pass clarification' });
    expect(reviewRes.status).toBe(200);

    const infoReqRes = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/request-info`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ message: 'Please confirm GST invoice number on booking' });
    expect(infoReqRes.status).toBe(200);
    expect(infoReqRes.body.data.request.expenseLifecycle.approvalStatus).toBe('needs_information');
    expect(infoReqRes.body.data.request.expenseLifecycle.reimbursementStatus).toBe('on_hold');

    // Employee responds to additional info request
    const replyRes = await emp.agent
      .post(`/api/requests/${expId}/respond-info`)
      .set('X-CSRF-Token', emp.csrfToken)
      .send({ responseNote: 'GST invoice #INV-998877 verified' });
    expect(replyRes.status).toBe(200);
    expect(replyRes.body.data.request.expenseLifecycle.reimbursementStatus).toBe('pending_payment');

    // Paid without transactionReference is rejected
    const missingRefRes = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/reimburse`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ reimbursementStatus: 'paid', transactionReference: '' });
    expect(missingRefRes.status).toBe(400);

    // Mark as processing, then paid with transaction reference
    const procRes = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/reimburse`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ reimbursementStatus: 'processing', note: 'Queued in NEFT batch' });
    expect(procRes.status).toBe(200);
    expect(procRes.body.data.request.expenseLifecycle.reimbursementStatus).toBe('processing');

    const paidRes = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/reimburse`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({
        reimbursementStatus: 'paid',
        transactionReference: 'UTR202612209988',
        paymentDate: '2026-12-20',
        note: 'Transferred via corporate NEFT'
      });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.request.expenseLifecycle.reimbursementStatus).toBe('paid');
    expect(paidRes.body.data.request.expenseLifecycle.transactionReference).toBe('UTR202612209988');
    expect(paidRes.body.data.request.expenseLifecycle.financeQueueStatus).toBe('completed');

    // Duplicate reimbursement once paid is blocked (409)
    const dupPay = await financeAgent.agent
      .post(`/api/finance/expenses/${expId}/reimburse`)
      .set('X-CSRF-Token', financeAgent.csrfToken)
      .send({ reimbursementStatus: 'paid', transactionReference: 'UTR-DUP' });
    expect(dupPay.status).toBe(409);

    // Real Finance dashboard metrics reflect DB records
    const dashRes = await financeAgent.agent.get('/api/finance/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.paidReimbursements).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.metrics.totalApprovedAmount).toBeGreaterThanOrEqual(12500);
  });
});
