import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb, createAuthedAgent } from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

function futureDate(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

describe('Leave Supporting Documents, HR Role, Approval Modes & Owner Governance', () => {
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

  it('validates leave attachments (PDF, WEBP, unsupported, >5MB) and enforces medical privacy rules', async () => {
    const [emp, mgr, hr, admin, owner] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD)
    ]);

    // Add a peer employee in the same org
    const peerRes = await admin.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Peer Dev',
        email: 'peer-leave@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        department: 'Engineering'
      });
    expect(peerRes.status).toBe(201);
    const peerEmp = await createAuthedAgent(app, 'peer-leave@flowops.demo', 'Password@123');

    // 1. Unsupported file type rejected
    const txtRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'sick',
          startDate: futureDate(5),
          endDate: futureDate(6),
          reason: 'Medical checkup'
        })
      )
      .attach('attachment', Buffer.from('plain text'), {
        filename: 'note.txt',
        contentType: 'text/plain'
      });
    expect(txtRes.status).toBe(400);

    // 2. Oversized file (> 5 MB) rejected
    const oversizedPdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      Buffer.alloc(5 * 1024 * 1024 + 512, 0x20)
    ]);
    const bigRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'sick',
          startDate: futureDate(5),
          endDate: futureDate(6),
          reason: 'Medical surgery recovery'
        })
      )
      .attach('attachment', oversizedPdf, {
        filename: 'big-report.pdf',
        contentType: 'application/pdf'
      });
    expect(bigRes.status).toBe(400);

    // 3. Valid PDF leave upload succeeds
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const pdfLeave = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'sick',
          startDate: futureDate(5),
          endDate: futureDate(7),
          reason: 'Hospital recovery leave'
        })
      )
      .attach('attachment', validPdf, {
        filename: 'medical-note.pdf',
        contentType: 'application/pdf'
      });

    expect(pdfLeave.status).toBe(201);
    const pdfReqId = pdfLeave.body.data.request._id;
    expect(pdfLeave.body.data.request.attachment.originalName).toBe('medical-note.pdf');

    // 4. Valid WEBP leave upload succeeds
    const validWebp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20
    ]);
    const webpLeave = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'leave')
      .field(
        'payload',
        JSON.stringify({
          leaveType: 'casual',
          startDate: futureDate(10),
          endDate: futureDate(11),
          reason: 'Supporting scan image'
        })
      )
      .attach('attachment', validWebp, {
        filename: 'prescription.webp',
        contentType: 'image/webp'
      });
    expect(webpLeave.status).toBe(201);

    // 5. Privacy checks on medical-note.pdf
    const [empDoc, mgrDoc, hrDoc, peerDoc, adminDoc, ownerDoc] = await Promise.all([
      emp.agent.get(`/api/requests/${pdfReqId}/attachment`),
      mgr.agent.get(`/api/requests/${pdfReqId}/attachment`),
      hr.agent.get(`/api/requests/${pdfReqId}/attachment`),
      peerEmp.agent.get(`/api/requests/${pdfReqId}/attachment`),
      admin.agent.get(`/api/requests/${pdfReqId}/attachment`),
      owner.agent.get(`/api/requests/${pdfReqId}/attachment`)
    ]);

    expect(empDoc.status).toBe(200);
    expect(empDoc.headers['content-type']).toContain('application/pdf');
    expect(mgrDoc.status).toBe(200);
    expect(hrDoc.status).toBe(200);
    expect(peerDoc.status).toBe(403);
    // Admins (and unassigned owners) must NOT automatically access sensitive leave documents
    expect(adminDoc.status).toBe(403);
    expect(ownerDoc.status).toBe(403);

    // 6. Cross-organization access is blocked
    const org2Agent = request.agent(app);
    await org2Agent.post('/api/auth/register').send({
      name: 'Other HR Org',
      email: 'owner@otherorg.demo',
      password: 'Password@123',
      organizationName: 'Delta Corp'
    });
    const crossDoc = await org2Agent.get(`/api/requests/${pdfReqId}/attachment`);
    expect(crossDoc.status).toBe(404);
  });

  it('returns actionableTaskId only for authorized pending approvers on Request Details', async () => {
    const [emp, mgr, admin] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD)
    ]);

    await admin.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Other Manager',
        email: 'unassigned-mgr@flowops.demo',
        password: 'Password@123',
        role: 'manager',
        department: 'Marketing'
      });
    const otherMgr = await createAuthedAgent(app, 'unassigned-mgr@flowops.demo', 'Password@123');

    const submitRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(18),
          endDate: futureDate(19),
          reason: 'Details panel visibility test'
        }
      });
    const reqId = submitRes.body.data.request._id;

    const [empDetails, mgrDetails, otherMgrDetails] = await Promise.all([
      emp.agent.get(`/api/requests/${reqId}`),
      mgr.agent.get(`/api/requests/${reqId}`),
      otherMgr.agent.get(`/api/requests/${reqId}`)
    ]);

    expect(empDetails.body.data.actionableTaskId).toBeNull();
    expect(mgrDetails.body.data.actionableTaskId).toBeTruthy();
    expect(otherMgrDetails.status).toBe(403);
  });

  it('supports HR leave management, Manager->HR (Option B) and HR-only (Option C) workflows, and blocks HR from expense approvals', async () => {
    const [emp, mgr, hr] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD)
    ]);

    // HR can view company leave requests, employee history, and leave analytics
    const [leavesRes, historyRes, hrAnalyticsRes] = await Promise.all([
      hr.agent.get('/api/hr/leave-requests'),
      hr.agent.get(`/api/hr/employees/${emp.data.user._id}/leave-history`),
      hr.agent.get('/api/hr/leave-analytics')
    ]);
    expect(leavesRes.status).toBe(200);
    expect(leavesRes.body.data.requests.length).toBeGreaterThanOrEqual(2);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data.summary.totalRequests).toBeGreaterThanOrEqual(2);
    expect(hrAnalyticsRes.status).toBe(200);

    // HR cannot access unrelated expense approval tasks or company-wide financial analytics
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const expenseTask = mgrTasks.body.data.tasks.find((t) => t.requestId?.requestType === 'expense');
    expect(expenseTask).toBeTruthy();

    const hrExpenseApprove = await hr.agent
      .post(`/api/approvals/${expenseTask._id}/approve`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ comment: 'HR should not approve expense' });
    expect(hrExpenseApprove.status).toBe(403);

    const hrExpenseDetails = await hr.agent.get(`/api/requests/${expenseTask.requestId._id}`);
    expect(hrExpenseDetails.status).toBe(403);

    const hrOrgAnalytics = await hr.agent.get('/api/analytics/overview');
    expect(hrOrgAnalytics.status).toBe(403);

    // Configure Option B: manager_then_hr
    const optBPolicy = await hr.agent
      .patch('/api/hr/leave-policy')
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ approvalMode: 'manager_then_hr' });
    expect(optBPolicy.status).toBe(200);

    const leaveB = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(25),
          endDate: futureDate(26),
          reason: 'Option B two-stage leave'
        }
      });
    const leaveBId = leaveB.body.data.request._id;

    // Manager approves -> moves to hr_approval
    const mgrBDetails = await mgr.agent.get(`/api/requests/${leaveBId}`);
    const mgrBApprove = await mgr.agent
      .post(`/api/approvals/${mgrBDetails.body.data.actionableTaskId}/approve`)
      .set('X-CSRF-Token', mgr.csrfToken)
      .send({ comment: 'Manager signed off' });
    expect(mgrBApprove.status).toBe(200);
    expect(mgrBApprove.body.data.execution.status).toBe('waiting_for_approval');

    // HR sees actionableTaskId and approves -> completed
    const hrBDetails = await hr.agent.get(`/api/requests/${leaveBId}`);
    expect(hrBDetails.body.data.actionableTaskId).toBeTruthy();
    const hrBApprove = await hr.agent
      .post(`/api/approvals/${hrBDetails.body.data.actionableTaskId}/approve`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ comment: 'HR verified leave balance' });
    expect(hrBApprove.status).toBe(200);
    expect(hrBApprove.body.data.execution.status).toBe('completed');

    // Configure Option C: hr_only
    const optCPolicy = await hr.agent
      .patch('/api/hr/leave-policy')
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ approvalMode: 'hr_only' });
    expect(optCPolicy.status).toBe(200);

    const leaveC = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'casual',
          startDate: futureDate(28),
          endDate: futureDate(28),
          reason: 'Option C HR-only leave'
        }
      });
    const leaveCId = leaveC.body.data.request._id;
    const hrCDetails = await hr.agent.get(`/api/requests/${leaveCId}`);
    expect(hrCDetails.body.data.tasks).toHaveLength(1);
    expect(hrCDetails.body.data.tasks[0].stage).toBe('hr_approval');
    expect(hrCDetails.body.data.actionableTaskId).toBeTruthy();
  });

  it('prevents Admin from performing Owner-only operations while allowing Owner governance', async () => {
    const [owner, admin, mgr] = await Promise.all([
      createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD)
    ]);

    // Admin cannot create another Admin
    const adminCreateAdmin = await admin.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Rogue Admin',
        email: 'rogue-admin@flowops.demo',
        password: 'Password@123',
        role: 'admin'
      });
    expect(adminCreateAdmin.status).toBe(403);

    // Admin cannot transfer ownership or delete organization
    const adminTransfer = await admin.agent
      .post('/api/organizations/transfer-ownership')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ newOwnerUserId: admin.data.user._id });
    expect(adminTransfer.status).toBe(403);

    const adminDelete = await admin.agent
      .delete('/api/organizations/current')
      .set('X-CSRF-Token', admin.csrfToken);
    expect(adminDelete.status).toBe(403);

    // Owner CAN create an Admin and transfer ownership
    const ownerCreateAdmin = await owner.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Second Admin',
        email: 'admin2@flowops.demo',
        password: 'Password@123',
        role: 'admin'
      });
    expect(ownerCreateAdmin.status).toBe(201);

    const transferOk = await owner.agent
      .post('/api/organizations/transfer-ownership')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ newOwnerUserId: mgr.data.user._id });
    expect(transferOk.status).toBe(200);

    // Previous owner is now Admin and can no longer delete the organization
    const oldOwnerDelete = await owner.agent
      .delete('/api/organizations/current')
      .set('X-CSRF-Token', owner.csrfToken);
    expect(oldOwnerDelete.status).toBe(403);

    // New owner CAN delete the organization
    const newOwnerDelete = await mgr.agent
      .delete('/api/organizations/current')
      .set('X-CSRF-Token', mgr.csrfToken);
    expect(newOwnerDelete.status).toBe(200);
  });
});
