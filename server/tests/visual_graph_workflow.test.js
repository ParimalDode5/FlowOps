import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';

function buildValidExpenseGraph() {
  return {
    nodes: [
      {
        id: 'n_trigger',
        type: 'trigger',
        label: 'Expense Submitted',
        position: { x: 50, y: 150 },
        config: { event: 'expense_submitted' }
      },
      {
        id: 'n_cond',
        type: 'condition',
        label: 'High Value >= 5000',
        position: { x: 250, y: 150 },
        config: { field: 'amount', operator: 'gte', value: 5000 }
      },
      {
        id: 'n_mgr_high',
        type: 'approval',
        label: 'Manager Approval (High)',
        position: { x: 480, y: 60 },
        config: {
          stageName: 'Manager Approval (High)',
          approver: { type: 'reporting_manager', value: 'manager' },
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        id: 'n_fin',
        type: 'approval',
        label: 'Finance Verification',
        position: { x: 720, y: 60 },
        config: {
          stageName: 'Finance Verification',
          approver: { type: 'capability', value: 'finance' },
          rejectionBehavior: 'reject_workflow'
        }
      },
      {
        id: 'n_action_fin',
        type: 'action',
        label: 'Notify Finance Ready',
        position: { x: 960, y: 60 },
        config: {
          actionType: 'mark_expense_ready_for_finance',
          title: 'Queued for Finance'
        }
      },
      {
        id: 'n_mgr_low',
        type: 'approval',
        label: 'Manager Approval (Standard)',
        position: { x: 480, y: 260 },
        config: {
          stageName: 'Manager Approval (Standard)',
          approver: { type: 'reporting_manager', value: 'manager' },
          rejectionBehavior: 'follow_rejected_edge'
        }
      },
      {
        id: 'n_end_ok',
        type: 'end',
        label: 'Approved',
        position: { x: 1180, y: 140 },
        config: { outcome: 'approved' }
      },
      {
        id: 'n_end_rej',
        type: 'end',
        label: 'Rejected',
        position: { x: 900, y: 340 },
        config: { outcome: 'rejected' }
      }
    ],
    edges: [
      { id: 'e1', source: 'n_trigger', target: 'n_cond', sourceHandle: null, label: '' },
      { id: 'e2', source: 'n_cond', target: 'n_mgr_high', sourceHandle: 'true', label: 'True' },
      { id: 'e3', source: 'n_cond', target: 'n_mgr_low', sourceHandle: 'false', label: 'False' },
      { id: 'e4', source: 'n_mgr_high', target: 'n_fin', sourceHandle: 'approved', label: 'Approved' },
      { id: 'e5', source: 'n_mgr_high', target: 'n_end_rej', sourceHandle: 'rejected', label: 'Rejected' },
      { id: 'e6', source: 'n_fin', target: 'n_action_fin', sourceHandle: 'approved', label: 'Approved' },
      { id: 'e7', source: 'n_fin', target: 'n_end_rej', sourceHandle: 'rejected', label: 'Rejected' },
      { id: 'e8', source: 'n_action_fin', target: 'n_end_ok', sourceHandle: null, label: '' },
      { id: 'e9', source: 'n_mgr_low', target: 'n_end_ok', sourceHandle: 'approved', label: 'Approved' },
      { id: 'e10', source: 'n_mgr_low', target: 'n_end_rej', sourceHandle: 'rejected', label: 'Rejected' }
    ]
  };
}

describe('Phase 4 — Visual Graph Workflow Validation, Branch Execution & Snapshot Isolation', () => {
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

  it('rejects invalid graphs (cycles, missing branches, orphans, unsupported actions) on publish', async () => {
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const wfs = (await admin.agent.get('/api/workflows')).body.data.workflows;
    const expenseWf = wfs.find((w) => w.workflowType === 'expense');

    // Cycle graph rejected
    const cycleRes = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 't1', type: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'a1',
              type: 'approval',
              label: 'A1',
              position: { x: 100, y: 0 },
              config: { approver: { type: 'reporting_manager', value: 'manager' } }
            },
            {
              id: 'a2',
              type: 'approval',
              label: 'A2',
              position: { x: 200, y: 0 },
              config: { approver: { type: 'role', value: 'owner' } }
            },
            { id: 'end1', type: 'end', label: 'Done', position: { x: 300, y: 0 }, config: { outcome: 'approved' } }
          ],
          edges: [
            { id: 'c1', source: 't1', target: 'a1' },
            { id: 'c2', source: 'a1', target: 'a2', sourceHandle: 'approved' },
            { id: 'c3', source: 'a2', target: 'a1', sourceHandle: 'approved' }, // cycle
            { id: 'c4', source: 'a2', target: 'end1', sourceHandle: 'rejected' }
          ]
        }
      });
    expect(cycleRes.status).toBe(400);
    expect(cycleRes.body.message).toMatch(/cycles/i);

    // Condition missing false branch rejected
    const missingFalse = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 't1', type: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'c1',
              type: 'condition',
              label: 'Check Amount',
              position: { x: 100, y: 0 },
              config: { field: 'amount', operator: 'gte', value: 5000 }
            },
            {
              id: 'a1',
              type: 'approval',
              label: 'Owner',
              position: { x: 200, y: 0 },
              config: { approver: { type: 'role', value: 'owner' } }
            },
            { id: 'e1', type: 'end', label: 'Done', position: { x: 300, y: 0 }, config: { outcome: 'approved' } }
          ],
          edges: [
            { id: 'ed1', source: 't1', target: 'c1' },
            { id: 'ed2', source: 'c1', target: 'a1', sourceHandle: 'true', label: 'True' },
            { id: 'ed3', source: 'a1', target: 'e1', sourceHandle: 'approved' }
          ]
        }
      });
    expect(missingFalse.status).toBe(400);
    expect(missingFalse.body.message).toMatch(/true and false/i);

    // Unsupported action node rejected
    const badAction = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 't1', type: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: {} },
            {
              id: 'act1',
              type: 'action',
              label: 'Eval JS',
              position: { x: 100, y: 0 },
              config: { actionType: 'eval_arbitrary_js' }
            },
            { id: 'e1', type: 'end', label: 'Done', position: { x: 200, y: 0 }, config: { outcome: 'approved' } }
          ],
          edges: [
            { id: 'ed1', source: 't1', target: 'act1' },
            { id: 'ed2', source: 'act1', target: 'e1' }
          ]
        }
      });
    expect(badAction.status).toBe(400);
    expect(badAction.body.message).toMatch(/unsupported action/i);
  });

  it('executes True/False graph branches, pause/resume, rejection branch, and preserves version snapshots', async () => {
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Create Finance user so Finance node resolves cleanly
    await owner.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', owner.csrfToken)
      .send({
        name: 'Fin Verifier',
        email: 'fin_graph@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        capabilities: ['finance'],
        department: 'Finance',
        managerId: owner.data.user._id
      });
    const finAgent = await createAuthedAgent(app, 'fin_graph@flowops.demo', 'Password@123');

    const wfs = (await admin.agent.get('/api/workflows')).body.data.workflows;
    const expenseWf = wfs.find((w) => w.workflowType === 'expense');

    // Old linear Leave workflow continues working alongside Expense graph workflow
    expect(wfs.find((w) => w.workflowType === 'leave').executionMode).toBe('linear');

    const graphPayload = buildValidExpenseGraph();

    // Save draft first — published version remains v1 linear
    const draftRes = await admin.agent
      .patch(`/api/workflows/${expenseWf._id}/draft`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ executionMode: 'graph', graph: graphPayload });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.workflow.executionMode).toBe('linear');

    // Publish graph -> becomes v2 graph
    const pubRes = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.workflow.version).toBe(2);
    expect(pubRes.body.data.workflow.executionMode).toBe('graph');

    // 1. Submit HIGH expense (₹7,500 >= 5000 -> TRUE branch: Manager -> Finance -> Action -> Approved)
    const highRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Graph High Travel',
          expenseCategory: 'travel',
          amount: 7500,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Graph condition true branch test'
        }
      });
    expect(highRes.status).toBe(201);
    const highId = highRes.body.data.request._id;
    const highExecId = highRes.body.data.execution._id;

    // Inspect execution trace while waiting at Manager Approval (High)
    const trace1 = await admin.agent.get(`/api/executions/${highExecId}`);
    expect(trace1.status).toBe(200);
    expect(trace1.body.data.execution.currentNodeId).toBe('n_mgr_high');
    expect(trace1.body.data.execution.selectedBranches[0].branch).toBe('true');

    // Publish v3 changing condition threshold to 999999 BEFORE approving v2 request -> v2 snapshot must stay isolated!
    const v3Graph = buildValidExpenseGraph();
    v3Graph.nodes[1].config.value = 999999;
    expect(
      (
        await admin.agent
          .post(`/api/workflows/${expenseWf._id}/publish`)
          .set('X-CSRF-Token', admin.csrfToken)
          .send({ executionMode: 'graph', graph: v3Graph })
      ).status
    ).toBe(200);

    // Manager approves high v2 request -> must STILL advance to Finance Verification under v2 snapshot
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const highMgrTask = mgrTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(highId));
    expect((await mgr.agent.post(`/api/approvals/${highMgrTask._id}/approve`).set('X-CSRF-Token', mgr.csrfToken).send({ comment: 'Mgr ok' })).status).toBe(200);

    const finTasks = await finAgent.agent.get('/api/approvals/my-tasks?status=pending');
    const highFinTask = finTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(highId));
    expect(highFinTask).toBeTruthy();
    expect((await finAgent.agent.post(`/api/approvals/${highFinTask._id}/approve`).set('X-CSRF-Token', finAgent.csrfToken).send({ comment: 'Fin ok' })).status).toBe(200);

    const traceDone = await admin.agent.get(`/api/executions/${highExecId}`);
    expect(traceDone.body.data.execution.status).toBe('completed');
    expect(traceDone.body.data.execution.workflowSnapshot.version).toBe(2);
    expect(traceDone.body.data.execution.completedNodes.map((c) => c.nodeId)).toEqual(
      expect.arrayContaining(['n_trigger', 'n_cond', 'n_mgr_high', 'n_fin', 'n_action_fin', 'n_end_ok'])
    );
    expect(traceDone.body.data.execution.approvalDecisions).toHaveLength(2);

    // 2. Submit LOW expense under v3 (₹1,200 < 999999 -> FALSE branch: Manager Standard -> Rejects -> End Rejected)
    const lowRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Graph False Rejection Test',
          expenseCategory: 'meals',
          amount: 1200,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Graph false branch rejection test'
        }
      });
    expect(lowRes.status).toBe(201);
    const lowId = lowRes.body.data.request._id;
    const lowExecId = lowRes.body.data.execution._id;

    const traceLow = await admin.agent.get(`/api/executions/${lowExecId}`);
    expect(traceLow.body.data.execution.currentNodeId).toBe('n_mgr_low');
    expect(traceLow.body.data.execution.selectedBranches[0].branch).toBe('false');

    const mgrTasks2 = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const lowMgrTask = mgrTasks2.body.data.tasks.find((t) => String(t.requestId._id) === String(lowId));
    const rejRes = await mgr.agent
      .post(`/api/approvals/${lowMgrTask._id}/reject`)
      .set('X-CSRF-Token', mgr.csrfToken)
      .send({ comment: 'Receipt missing' });
    expect(rejRes.status).toBe(200);

    const lowFinal = await emp.agent.get(`/api/requests/${lowId}`);
    expect(lowFinal.body.data.request.status).toBe('rejected');
    expect(lowFinal.body.data.execution.status).toBe('rejected');
    expect(lowFinal.body.data.execution.completedNodes.some((n) => n.nodeId === 'n_end_rej')).toBe(true);
  });
});
