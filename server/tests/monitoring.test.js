import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import app from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb, createAuthedAgent } from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

describe('Dashboards, Executions, Analytics, Workflow Toggles & Cancellation', () => {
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

  it('returns role-appropriate real dashboard metrics for all 4 roles and analytics overview', async () => {
    const [emp, mgr, admin, owner] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD)
    ]);

    const [empDash, mgrDash, adminDash, ownerDash, analyticsRes, execRes] = await Promise.all([
      emp.agent.get('/api/dashboard'),
      mgr.agent.get('/api/dashboard'),
      admin.agent.get('/api/dashboard'),
      owner.agent.get('/api/dashboard'),
      admin.agent.get('/api/analytics/overview'),
      owner.agent.get('/api/executions')
    ]);

    expect(empDash.status).toBe(200);
    expect(empDash.body.data.metrics.totalRequests).toBe(5);
    expect(empDash.body.data.metrics.approvedRequests).toBe(1);
    expect(empDash.body.data.metrics.rejectedRequests).toBe(1);
    expect(empDash.body.data.metrics.pendingRequests).toBe(3);

    expect(mgrDash.status).toBe(200);
    expect(mgrDash.body.data.metrics.pendingApprovals).toBe(2);

    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.metrics.activeWorkflows).toBe(3);

    expect(ownerDash.status).toBe(200);
    expect(ownerDash.body.data.metrics.totalRequests).toBe(5);

    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.summary.totalRequests).toBe(5);
    expect(analyticsRes.body.data.summary.completedWorkflows).toBe(1);

    expect(execRes.status).toBe(200);
    expect(execRes.body.data.executions).toHaveLength(5);
  });

  it('blocks submissions to deactivated workflows and supports request cancellation', async () => {
    const [emp, admin] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD)
    ]);

    const wfRes = await admin.agent.get('/api/workflows');
    const purchaseWf = wfRes.body.data.workflows.find((w) => w.workflowType === 'purchase');

    const toggleOff = await admin.agent
      .patch(`/api/workflows/${purchaseWf._id}/status`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ isActive: false });
    expect(toggleOff.status).toBe(200);
    expect(toggleOff.body.data.workflow.isActive).toBe(false);

    const blockedSubmit = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'Laptop Stand',
          category: 'hardware',
          quantity: 1,
          estimatedCost: 2000,
          businessJustification: 'Ergonomic desk setup'
        }
      });
    expect(blockedSubmit.status).toBe(400);

    const myReqs = await emp.agent.get('/api/requests/my?status=in_review');
    const targetReq = myReqs.body.data.requests[0];

    const cancelRes = await emp.agent
      .patch(`/api/requests/${targetReq._id}/cancel`)
      .set('X-CSRF-Token', emp.csrfToken);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.request.status).toBe('cancelled');
  });
});
