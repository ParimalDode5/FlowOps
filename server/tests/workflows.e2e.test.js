import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import app from '../src/app.js';
import { startTestDb, clearTestDb, stopTestDb, createAuthedAgent } from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

function futureDate(daysAhead) {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString().slice(0, 10);
}

describe('Workflow Execution Engine & End-to-End Business Flows', () => {
  let empSession;
  let mgrSession;
  let ownerSession;
  let adminSession;

  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    await seedDemoData();
    [empSession, mgrSession, ownerSession, adminSession] = await Promise.all([
      createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD),
      createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD)
    ]);
  });

  it('rejects invalid leave date ranges and negative expense amounts', async () => {
    const invalidLeave = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(10),
          endDate: futureDate(5),
          reason: 'Invalid end before start date'
        }
      });
    expect(invalidLeave.status).toBe(400);

    const pastLeave = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'sick',
          startDate: futureDate(-5),
          endDate: futureDate(-3),
          reason: 'Past date should fail leave policy'
        }
      });
    expect(pastLeave.status).toBe(400);

    const negativeExpense = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Invalid expense',
          expenseCategory: 'meals',
          amount: -250,
          expenseDate: futureDate(-1),
          description: 'Negative amount test'
        }
      });
    expect(negativeExpense.status).toBe(400);
  });

  it('runs leave workflow end-to-end: submit -> pause -> manager approve -> completed + notifications + history', async () => {
    const submitRes = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: futureDate(20),
          endDate: futureDate(22),
          reason: 'Family wedding ceremony'
        }
      });

    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.data.request._id;
    expect(submitRes.body.data.request.status).toBe('in_review');
    expect(submitRes.body.data.execution.status).toBe('waiting_for_approval');

    const tasksRes = await mgrSession.agent.get('/api/approvals/my-tasks?status=pending');
    expect(tasksRes.status).toBe(200);
    const matchingTask = tasksRes.body.data.tasks.find((t) => t.requestId._id === reqId);
    expect(matchingTask).toBeTruthy();

    const approveRes = await mgrSession.agent
      .post(`/api/approvals/${matchingTask._id}/approve`)
      .set('X-CSRF-Token', mgrSession.csrfToken)
      .send({ comment: 'Approved by engineering manager' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.execution.status).toBe('completed');
    expect(approveRes.body.data.execution.completedAt).toBeTruthy();

    const detailsRes = await empSession.agent.get(`/api/requests/${reqId}`);
    expect(detailsRes.status).toBe(200);
    expect(detailsRes.body.data.request.status).toBe('approved');
    expect(detailsRes.body.data.activityLogs.length).toBeGreaterThanOrEqual(4);

    const dupApprove = await mgrSession.agent
      .post(`/api/approvals/${matchingTask._id}/approve`)
      .set('X-CSRF-Token', mgrSession.csrfToken)
      .send({ comment: 'Trying again' });
    expect(dupApprove.status).toBe(409);

    const notifRes = await empSession.agent.get('/api/notifications?unreadOnly=true');
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThan(0);

    const firstNotifId = notifRes.body.data.notifications[0]._id;
    const readOne = await empSession.agent
      .patch(`/api/notifications/${firstNotifId}/read`)
      .set('X-CSRF-Token', empSession.csrfToken);
    expect(readOne.status).toBe(200);
    expect(readOne.body.data.notification.isRead).toBe(true);

    const readAll = await empSession.agent
      .patch('/api/notifications/read-all')
      .set('X-CSRF-Token', empSession.csrfToken);
    expect(readAll.status).toBe(200);
  });

  it('completes expense below ₹10,000 with single manager approval', async () => {
    const submitRes = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Cab fare to client office',
          expenseCategory: 'travel',
          amount: 1200,
          expenseDate: futureDate(-1),
          description: 'Airport and client site cab receipts'
        }
      });

    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.data.request._id;

    const mgrTasks = await mgrSession.agent.get('/api/approvals/my-tasks?status=pending');
    const task = mgrTasks.body.data.tasks.find((t) => t.requestId._id === reqId);

    const approveRes = await mgrSession.agent
      .post(`/api/approvals/${task._id}/approve`)
      .set('X-CSRF-Token', mgrSession.csrfToken)
      .send({ comment: 'Looks good' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.execution.status).toBe('completed');

    const detailsRes = await empSession.agent.get(`/api/requests/${reqId}`);
    expect(detailsRes.body.data.request.status).toBe('approved');
    expect(detailsRes.body.data.tasks).toHaveLength(1);
  });

  it('escalates expense >= ₹10,000 to Owner/Admin after manager approval and preserves snapshot on workflow edits', async () => {
    const submitRes = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Production Load Testing Cloud Credits',
          expenseCategory: 'software',
          amount: 15000,
          expenseDate: futureDate(-1),
          description: 'AWS load cluster test credits for Q4 release'
        }
      });

    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.data.request._id;
    const workflowId = submitRes.body.data.request.workflowId._id;

    const wfUpdate = await adminSession.agent
      .patch(`/api/workflows/${workflowId}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ config: { escalationThreshold: 50000 } });
    expect(wfUpdate.status).toBe(200);
    expect(wfUpdate.body.data.workflow.version).toBe(2);

    const mgrTasks = await mgrSession.agent.get('/api/approvals/my-tasks?status=pending');
    const mgrTask = mgrTasks.body.data.tasks.find((t) => t.requestId._id === reqId);

    const mgrApprove = await mgrSession.agent
      .post(`/api/approvals/${mgrTask._id}/approve`)
      .set('X-CSRF-Token', mgrSession.csrfToken)
      .send({ comment: 'Manager approved, needs executive sign-off' });

    expect(mgrApprove.status).toBe(200);
    expect(mgrApprove.body.data.execution.status).toBe('waiting_for_approval');

    const ownerTasks = await ownerSession.agent.get('/api/approvals/my-tasks?status=pending');
    const escalatedTask = ownerTasks.body.data.tasks.find((t) => t.requestId._id === reqId);
    expect(escalatedTask).toBeTruthy();
    expect(escalatedTask.stage).toBe('escalated_approval');

    const ownerApprove = await ownerSession.agent
      .post(`/api/approvals/${escalatedTask._id}/approve`)
      .set('X-CSRF-Token', ownerSession.csrfToken)
      .send({ comment: 'Executive approval granted' });

    expect(ownerApprove.status).toBe(200);
    expect(ownerApprove.body.data.execution.status).toBe('completed');

    const detailsRes = await empSession.agent.get(`/api/requests/${reqId}`);
    expect(detailsRes.body.data.request.status).toBe('approved');
    expect(detailsRes.body.data.tasks).toHaveLength(2);
  });

  it('terminates workflow immediately on rejection and supports purchase requests', async () => {
    const submitRes = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'Ergonomic Office Chairs',
          category: 'furniture',
          quantity: 2,
          estimatedCost: 12000,
          businessJustification: 'New engineering workstations'
        }
      });

    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.data.request._id;

    const mgrTasks = await mgrSession.agent.get('/api/approvals/my-tasks?status=pending');
    const task = mgrTasks.body.data.tasks.find((t) => t.requestId._id === reqId);

    const rejectRes = await mgrSession.agent
      .post(`/api/approvals/${task._id}/reject`)
      .set('X-CSRF-Token', mgrSession.csrfToken)
      .send({ comment: 'Deferred until next quarter budget cycle' });

    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.execution.status).toBe('rejected');

    const detailsRes = await empSession.agent.get(`/api/requests/${reqId}`);
    expect(detailsRes.body.data.request.status).toBe('rejected');
    expect(detailsRes.body.data.tasks).toHaveLength(1);
  });

  it('prevents duplicate request submissions via idempotencyKey', async () => {
    const key = 'submit-click-guard-123';
    const body = {
      requestType: 'expense',
      idempotencyKey: key,
      payload: {
        expenseTitle: 'Keyboard replacement',
        expenseCategory: 'equipment',
        amount: 2500,
        expenseDate: futureDate(-1),
        description: 'Mechanical keyboard for dev setup'
      }
    };

    const first = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send(body);
    expect(first.status).toBe(201);

    const second = await empSession.agent
      .post('/api/requests')
      .set('X-CSRF-Token', empSession.csrfToken)
      .send(body);
    expect(second.status).toBe(409);
  });
});
