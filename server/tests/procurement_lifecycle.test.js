import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

const VALID_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);

describe('Phase 3 — Procurement Capability & Full Purchase Lifecycle', () => {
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

  it('executes Manager -> Finance -> Owner approval, vendor quotes, PO, partial & full delivery, and closure', async () => {
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Assign scoped Finance & Procurement members (including dual-capability check)
    await owner.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Fin Specialist',
        email: 'fin_buyer@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        capabilities: ['finance'],
        department: 'Finance',
        managerId: owner.data.user._id
      });
    await owner.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Proc Specialist',
        email: 'proc_buyer@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        capabilities: ['procurement'],
        department: 'Procurement',
        managerId: owner.data.user._id
      });

    const finAgent = await createAuthedAgent(app, 'fin_buyer@flowops.demo', 'Password@123');
    const procAgent = await createAuthedAgent(app, 'proc_buyer@flowops.demo', 'Password@123');

    // Configure Purchase workflow with Manager -> Finance -> Owner (>= 25000)
    const wfList = (await admin.agent.get('/api/workflows')).body.data.workflows;
    const purchaseWf = wfList.find((w) => w.workflowType === 'purchase');
    const pubRes = await admin.agent
      .post(`/api/workflows/${purchaseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        approvalStages: [
          {
            stageId: 'mgr_review',
            name: 'Manager Review',
            order: 1,
            approver: { type: 'reporting_manager', value: 'manager' },
            required: true
          },
          {
            stageId: 'fin_budget',
            name: 'Finance Budget Check',
            order: 2,
            approver: { type: 'capability', value: 'finance' },
            required: true
          },
          {
            stageId: 'owner_high_val',
            name: 'Owner Budget Approval',
            order: 3,
            approver: { type: 'role', value: 'owner' },
            condition: { enabled: true, field: 'estimatedCost', operator: 'gte', value: 25000 },
            required: true
          }
        ]
      });
    expect(pubRes.status).toBe(200);

    // Employee submits requisition for 4 workstations totaling 60000
    const subRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'Developer Workstations',
          description: '32GB RAM / 1TB NVMe laptops',
          category: 'hardware',
          quantity: 4,
          unitPrice: 15000,
          estimatedCost: 60000,
          currency: 'INR',
          costCenter: 'Engineering',
          preferredVendor: 'Dell Business',
          businessJustification: 'New engineering onboarding cohort'
        }
      });
    expect(subRes.status).toBe(201);
    const reqId = subRes.body.data.request._id;
    expect(subRes.body.data.request.purchaseLifecycle.approvalStatus).toBe('pending_approval');
    expect(subRes.body.data.request.purchaseLifecycle.procurementStatus).toBe('not_started');

    // Unauthorized users (employee / finance-only / admin without procurement) blocked from procurement endpoints
    for (const actor of [emp, finAgent, admin]) {
      const blocked = await actor.agent
        .post(`/api/procurement/purchases/${reqId}/purchase-order`)
        .set('X-CSRF-Token', actor.csrfToken)
        .send({ poNumber: 'PO-ILLEGAL', selectedSupplier: 'Rogue Vendor' });
      expect(blocked.status).toBe(403);
    }

    // Procurement adds two vendor quotations during review
    const q1 = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/quotations`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .field('supplierName', 'Dell Business')
      .field('quotedAmount', '58000')
      .field('deliveryEstimate', '5 days')
      .attach('attachment', VALID_PDF, { filename: 'dell-quote.pdf', contentType: 'application/pdf' });
    expect(q1.status).toBe(201);

    const q2 = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/quotations`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({
        supplierName: 'CDW Tech',
        quotedAmount: 61000,
        deliveryEstimate: '3 days',
        comments: 'Express courier included'
      });
    expect(q2.status).toBe(201);
    expect(q2.body.data.request.purchaseLifecycle.quotations).toHaveLength(2);

    const dellQuoteId = q2.body.data.request.purchaseLifecycle.quotations[0].quotationId;
    const selRes = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/select-supplier`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({ quotationId: dellQuoteId, selectionReason: 'Lowest quote with 3-yr ProSupport' });
    expect(selRes.status).toBe(200);
    expect(selRes.body.data.request.purchaseLifecycle.selectedSupplier).toBe('Dell Business');

    // PO cannot be issued before approvals finish!
    const earlyPo = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/purchase-order`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({ poNumber: 'PO-TOO-EARLY' });
    expect(earlyPo.status).toBe(400);

    // Manager approves -> Finance approves -> Owner approves
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const t1 = mgrTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(reqId));
    expect((await mgr.agent.post(`/api/approvals/${t1._id}/approve`).set('X-CSRF-Token', mgr.csrfToken).send({ comment: 'Team needs laptops' })).status).toBe(200);

    const finTasks = await finAgent.agent.get('/api/approvals/my-tasks?status=pending');
    const t2 = finTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(reqId));
    expect((await finAgent.agent.post(`/api/approvals/${t2._id}/approve`).set('X-CSRF-Token', finAgent.csrfToken).send({ comment: 'Capex budget confirmed' })).status).toBe(200);

    const ownerTasks = await owner.agent.get('/api/approvals/my-tasks?status=pending');
    const t3 = ownerTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(reqId));
    expect((await owner.agent.post(`/api/approvals/${t3._id}/approve`).set('X-CSRF-Token', owner.csrfToken).send({ comment: 'Approved' })).status).toBe(200);

    // Approved for purchase, NOT ordered yet
    const approvedCheck = await procAgent.agent.get(`/api/requests/${reqId}`);
    expect(approvedCheck.body.data.request.purchaseLifecycle.approvalStatus).toBe('approved_for_purchase');
    expect(approvedCheck.body.data.request.purchaseLifecycle.procurementStatus).toBe('pending_review');

    // Place PO with PO PDF attachment
    const poRes = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/purchase-order`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .field('poNumber', 'PO-2026-0042')
      .field('orderDate', '2026-12-20')
      .field('expectedDeliveryDate', '2026-12-27')
      .attach('attachment', VALID_PDF, { filename: 'PO-2026-0042.pdf', contentType: 'application/pdf' });
    expect(poRes.status).toBe(200);
    expect(poRes.body.data.request.purchaseLifecycle.procurementStatus).toBe('ordered');
    expect(poRes.body.data.request.purchaseLifecycle.poNumber).toBe('PO-2026-0042');

    // Authorized PO doc download succeeds
    const poDocRes = await emp.agent.get(`/api/requests/${reqId}/documents/po`);
    expect(poDocRes.status).toBe(200);

    // Partial delivery (2 of 4)
    const deliv1 = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/deliveries`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .field('receivedQuantity', '2')
      .field('note', 'Batch 1 arrived')
      .attach('attachment', VALID_PNG, { filename: 'challan-1.png', contentType: 'image/png' });
    expect(deliv1.status).toBe(200);
    expect(deliv1.body.data.request.purchaseLifecycle.procurementStatus).toBe('partially_received');
    expect(deliv1.body.data.request.purchaseLifecycle.deliveredQuantity).toBe(2);

    // Cannot close before full delivery
    const earlyClose = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/close`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({});
    expect(earlyClose.status).toBe(400);

    // Over-delivery rejected
    const overDeliv = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/deliveries`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({ receivedQuantity: 5 });
    expect(overDeliv.status).toBe(400);

    // Remaining delivery (2 of 4) -> received -> close
    const deliv2 = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/deliveries`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({ receivedQuantity: 2, note: 'Final batch arrived' });
    expect(deliv2.status).toBe(200);
    expect(deliv2.body.data.request.purchaseLifecycle.procurementStatus).toBe('received');
    expect(deliv2.body.data.request.purchaseLifecycle.deliveredQuantity).toBe(4);

    const closeRes = await procAgent.agent
      .post(`/api/procurement/purchases/${reqId}/close`)
      .set('X-CSRF-Token', procAgent.csrfToken)
      .send({ procurementNotes: 'Verified all 4 laptops serialized in IT inventory' });
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.request.purchaseLifecycle.procurementStatus).toBe('closed');

    // Procurement dashboard reports real DB metrics
    const dashRes = await procAgent.agent.get('/api/procurement/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.completedPurchases).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.metrics.approvedPurchases).toBeGreaterThanOrEqual(1);
  });
});
