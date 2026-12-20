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

describe('Authorization, Role Isolation, and Multi-Tenant Security', () => {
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

  it('blocks employees from admin/manager endpoints and analytics', async () => {
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    const [execRes, analyticsRes, approvalRes, addMemberRes] = await Promise.all([
      emp.agent.get('/api/executions'),
      emp.agent.get('/api/analytics/overview'),
      emp.agent.get('/api/approvals/my-tasks'),
      emp.agent
        .post('/api/organizations/members')
        .set('X-CSRF-Token', emp.csrfToken)
        .send({
          name: 'Rogue User',
          email: 'rogue@flowops.demo',
          password: 'Password@123',
          role: 'admin'
        })
    ]);

    expect(execRes.status).toBe(403);
    expect(analyticsRes.status).toBe(403);
    expect(approvalRes.status).toBe(403);
    expect(addMemberRes.status).toBe(403);
  });

  it('prevents a manager from approving an unassigned task and blocks self-approval', async () => {
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const manager = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const employee = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    const newMgrRes = await admin.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Other Manager',
        email: 'manager2@flowops.demo',
        password: 'Password@123',
        role: 'manager',
        department: 'Sales',
        managerId: admin.data.user._id
      });
    expect(newMgrRes.status).toBe(201);
    const manager2 = await createAuthedAgent(app, 'manager2@flowops.demo', 'Password@123');

    const mgrTasks = await manager.agent.get('/api/approvals/my-tasks?status=pending');
    const firstTask = mgrTasks.body.data.tasks[0];
    expect(firstTask).toBeTruthy();

    const hijackRes = await manager2.agent
      .post(`/api/approvals/${firstTask._id}/approve`)
      .set('X-CSRF-Token', manager2.csrfToken)
      .send({ comment: 'Unauthorized approval attempt' });
    expect(hijackRes.status).toBe(403);

    const mgrSubmit = await manager.agent
      .post('/api/requests')
      .set('X-CSRF-Token', manager.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Team Offsite Supplies',
          expenseCategory: 'office_supplies',
          amount: 1500,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Whiteboard markers and sticky notes'
        }
      });
    expect(mgrSubmit.status).toBe(201);

    const adminTasks = await admin.agent.get('/api/approvals/my-tasks?status=pending');
    const mgrReqTask = adminTasks.body.data.tasks.find(
      (t) => t.requestId._id === mgrSubmit.body.data.request._id
    );
    expect(mgrReqTask).toBeTruthy();

    const selfApprove = await manager.agent
      .post(`/api/approvals/${mgrReqTask._id}/approve`)
      .set('X-CSRF-Token', manager.csrfToken)
      .send({ comment: 'Trying to self-approve' });
    expect(selfApprove.status).toBe(403);

    const empApprove = await employee.agent
      .post(`/api/approvals/${firstTask._id}/approve`)
      .set('X-CSRF-Token', employee.csrfToken)
      .send({});
    expect(empApprove.status).toBe(403);
  });

  it('enforces strict cross-organization data isolation and handles missing approvers safely', async () => {
    const empOrg1 = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const org1Reqs = await empOrg1.agent.get('/api/requests/my');
    const org1RequestId = org1Reqs.body.data.requests[0]._id;

    const org2Agent = request.agent(app);
    const org2Reg = await org2Agent.post('/api/auth/register').send({
      name: 'Org2 Owner',
      email: 'owner@org2.demo',
      password: 'Password@123',
      organizationName: 'Beta Corp'
    });
    expect(org2Reg.status).toBe(201);
    const org2Csrf = extractCookieValue(org2Reg.headers['set-cookie'], 'flowops_csrf');

    const crossRead = await org2Agent.get(`/api/requests/${org1RequestId}`);
    expect(crossRead.status).toBe(404);

    const org2List = await org2Agent.get('/api/requests');
    expect(org2List.status).toBe(200);
    expect(org2List.body.data.requests).toHaveLength(0);

    const noMgrSubmit = await org2Agent
      .post('/api/requests')
      .set('X-CSRF-Token', org2Csrf)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Solo Owner Expense',
          expenseCategory: 'other',
          amount: 500,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Testing missing approver handling'
        }
      });
    expect(noMgrSubmit.status).toBe(201);
    expect(noMgrSubmit.body.data.execution.status).toBe('failed');
    expect(noMgrSubmit.body.data.execution.error.code).toBe('MISSING_APPROVER');
    expect(noMgrSubmit.body.data.request.status).toBe('failed');
  });
});
