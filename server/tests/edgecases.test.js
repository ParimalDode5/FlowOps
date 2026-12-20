import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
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
import { assertValidExecutionTransition, evaluateConditionStep } from '../src/engine/executionTransitions.js';

function futureDate(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

describe('Engine Unit Rules, Secure Attachment Access, Leave Policy & Cross-Org Guards', () => {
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

  it('enforces valid execution state transitions and deterministic condition evaluation', () => {
    expect(() => assertValidExecutionTransition('running', 'waiting_for_approval')).not.toThrow();
    expect(() => assertValidExecutionTransition('waiting_for_approval', 'completed')).not.toThrow();
    expect(() => assertValidExecutionTransition('completed', 'running')).toThrow(/Invalid workflow execution transition/);
    expect(() => assertValidExecutionTransition('rejected', 'completed')).toThrow(/Invalid workflow execution transition/);

    const condStep = {
      config: { field: 'amount', operator: 'gte', configKey: 'escalationThreshold' }
    };
    expect(evaluateConditionStep(condStep, { amount: 9999 }, { escalationThreshold: 10000 })).toBe(false);
    expect(evaluateConditionStep(condStep, { amount: 10000 }, { escalationThreshold: 10000 })).toBe(true);
  });

  it('stores receipts privately, rejects spoofed PNGs, and enforces authenticated attachment access control', async () => {
    const [emp, mgr, admin, owner] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD)
    ]);

    // Add a second employee and second manager in the same organization
    const [emp2Create, mgr2Create] = await Promise.all([
      admin.agent
        .post('/api/organizations/members')
        .set('X-CSRF-Token', admin.csrfToken)
        .send({
          name: 'Peer Employee',
          email: 'peer@flowops.demo',
          password: 'Password@123',
          role: 'employee',
          department: 'Sales'
        }),
      admin.agent
        .post('/api/organizations/members')
        .set('X-CSRF-Token', admin.csrfToken)
        .send({
          name: 'Unassigned Manager',
          email: 'other-mgr@flowops.demo',
          password: 'Password@123',
          role: 'manager',
          department: 'Sales'
        })
    ]);
    expect(emp2Create.status).toBe(201);
    expect(mgr2Create.status).toBe(201);

    const [peerEmp, otherMgr] = await Promise.all([
      createAuthedAgent(app, 'peer@flowops.demo', 'Password@123'),
      createAuthedAgent(app, 'other-mgr@flowops.demo', 'Password@123')
    ]);

    // Valid minimal PNG header
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const validUpload = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Receipted Cab Ride',
          expenseCategory: 'travel',
          amount: 850,
          expenseDate: futureDate(-1),
          description: 'Airport drop with PNG receipt'
        })
      )
      .attach('receipt', validPng, { filename: 'receipt.png', contentType: 'image/png' });

    expect(validUpload.status).toBe(201);
    const reqId = validUpload.body.data.request._id;
    const storedName = validUpload.body.data.request.attachment.storedName;
    expect(validUpload.body.data.request.attachment.url).toBe(`/api/requests/${reqId}/attachment`);

    // Old public /uploads static path must NOT serve files
    const publicAttempt = await request(app).get(`/uploads/${storedName}`);
    expect(publicAttempt.status).toBe(404);

    // Unauthenticated attachment download -> 401
    const unauthDownload = await request(app).get(`/api/requests/${reqId}/attachment`);
    expect(unauthDownload.status).toBe(401);

    // Requester, assigned manager, and owner can retrieve the attachment
    const [empFile, mgrFile, ownerFile] = await Promise.all([
      emp.agent.get(`/api/requests/${reqId}/attachment`),
      mgr.agent.get(`/api/requests/${reqId}/attachment`),
      owner.agent.get(`/api/requests/${reqId}/attachment`)
    ]);
    expect(empFile.status).toBe(200);
    expect(empFile.headers['content-type']).toContain('image/png');
    expect(empFile.headers['x-content-type-options']).toBe('nosniff');
    expect(mgrFile.status).toBe(200);
    expect(ownerFile.status).toBe(200);

    // Peer employee and unassigned manager in same org -> 403 Forbidden
    const [peerForbidden, otherMgrForbidden] = await Promise.all([
      peerEmp.agent.get(`/api/requests/${reqId}/attachment`),
      otherMgr.agent.get(`/api/requests/${reqId}/attachment`)
    ]);
    expect(peerForbidden.status).toBe(403);
    expect(otherMgrForbidden.status).toBe(403);

    // User from another organization -> 404 Not Found
    const org2Agent = request.agent(app);
    await org2Agent.post('/api/auth/register').send({
      name: 'Foreign Owner',
      email: 'owner@foreign.demo',
      password: 'Password@123',
      organizationName: 'Foreign Corp'
    });
    const crossOrgFile = await org2Agent.get(`/api/requests/${reqId}/attachment`);
    expect(crossOrgFile.status).toBe(404);

    // Spoofed file claiming to be .png with plain text bytes
    const spoofedPng = Buffer.from('not-actually-a-png-file');
    const spoofedUpload = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .field('requestType', 'expense')
      .field(
        'payload',
        JSON.stringify({
          expenseTitle: 'Spoofed Receipt',
          expenseCategory: 'travel',
          amount: 500,
          expenseDate: futureDate(-1),
          description: 'Should fail magic byte check'
        })
      )
      .attach('receipt', spoofedPng, { filename: 'fake.png', contentType: 'image/png' });

    expect(spoofedUpload.status).toBe(400);
    expect(spoofedUpload.body.message).toMatch(/signature/i);
  });

  it('enforces leave policy notice days and max duration configured by HR (blocking Admin from leave policy)', async () => {
    const [emp, hr, admin] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD)
    ]);

    const wfRes = await hr.agent.get('/api/workflows');
    const leaveWf = wfRes.body.data.workflows.find((w) => w.workflowType === 'leave');

    const adminBlocked = await admin.agent
      .patch(`/api/workflows/${leaveWf._id}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ config: { minimumNoticeDays: 5 } });
    expect(adminBlocked.status).toBe(403);

    const updateWf = await hr.agent
      .patch(`/api/workflows/${leaveWf._id}`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ config: { minimumNoticeDays: 5, maxLeaveDays: 7 } });
    expect(updateWf.status).toBe(200);
    expect(updateWf.body.data.workflow.config.minimumNoticeDays).toBe(5);
    expect(updateWf.body.data.workflow.config.maxLeaveDays).toBe(7);

    const tooSoon = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(2),
          endDate: futureDate(3),
          reason: 'Short notice leave request'
        }
      });
    expect(tooSoon.status).toBe(400);

    const tooLong = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(10),
          endDate: futureDate(19),
          reason: 'Extended vacation exceeding cap'
        }
      });
    expect(tooLong.status).toBe(400);
  });

  it('supports two-step registration + organization setup and blocks cross-org workflow/task/execution access', async () => {
    const [mgr1, admin1] = await Promise.all([
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD)
    ]);

    const wf1Res = await admin1.agent.get('/api/workflows');
    const wf1Id = wf1Res.body.data.workflows[0]._id;

    const tasks1Res = await mgr1.agent.get('/api/approvals/my-tasks?status=pending');
    const task1Id = tasks1Res.body.data.tasks[0]._id;

    const exec1Res = await admin1.agent.get('/api/executions');
    const exec1Id = exec1Res.body.data.executions[0]._id;

    const org2Agent = request.agent(app);
    const reg = await org2Agent.post('/api/auth/register').send({
      name: 'Delayed Founder',
      email: 'founder@gamma.io',
      password: 'Password@123'
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.organization).toBeNull();
    const regCsrf = extractCookieValue(reg.headers['set-cookie'], 'flowops_csrf');

    const beforeOrg = await org2Agent.get('/api/dashboard');
    expect(beforeOrg.status).toBe(403);

    const orgSetup = await org2Agent
      .post('/api/organizations')
      .set('X-CSRF-Token', regCsrf)
      .send({ name: 'Gamma Innovations', industry: 'SaaS', currency: 'INR' });
    expect(orgSetup.status).toBe(201);

    const [crossWf, crossTask, crossExec] = await Promise.all([
      org2Agent.get(`/api/workflows/${wf1Id}`),
      org2Agent
        .post(`/api/approvals/${task1Id}/approve`)
        .set('X-CSRF-Token', regCsrf)
        .send({ comment: 'Cross-org attack' }),
      org2Agent.get(`/api/executions/${exec1Id}`)
    ]);

    expect(crossWf.status).toBe(404);
    expect(crossTask.status).toBe(404);
    expect(crossExec.status).toBe(404);
  });
});
