import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';
import Workflow from '../src/models/Workflow.js';
import ApprovalTask from '../src/models/ApprovalTask.js';
import Request from '../src/models/Request.js';
import Notification from '../src/models/Notification.js';
import Membership from '../src/models/Membership.js';
import User from '../src/models/User.js';
import WorkflowExecution from '../src/models/WorkflowExecution.js';
import { migrateLegacyExpenses } from '../src/seed/migrateLegacyExpenses.js';

describe('FlowOps Final Configuration Audit Fixes', () => {
  beforeAll(async () => {
    await startTestDb();
  });

  afterAll(async () => {
    await stopTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it('allows capability assignment during member creation & grants Finance/Procurement employees company request access', async () => {
    await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const plainEmp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Create a Finance+Procurement employee member
    const createRes = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Kiran Rao',
        email: 'kiran.finproc@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: ['finance', 'procurement'],
        department: 'Finance & Ops'
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.member.capabilities).toEqual(
      expect.arrayContaining(['finance', 'procurement'])
    );

    // Manager submits a company expense request
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const reqRes = await mgr.agent
      .post('/api/requests')
      .set('x-csrf-token', mgr.csrfToken)
      .send({
        requestType: 'expense',
        expenseTitle: 'Team Lunch Invoice',
        expenseCategory: 'food',
        amount: 1800,
        expenseDate: new Date().toISOString().slice(0, 10),
        description: 'Client sprint workshop lunch'
      });
    expect(reqRes.status).toBe(201);

    // Plain employee calling GET /api/requests is restricted to their own requests (cannot see manager's expense)
    const plainAllRes = await plainEmp.agent.get('/api/requests');
    expect(plainAllRes.status).toBe(200);
    expect(plainAllRes.body.data.requests.some((r) => r.title === 'Team Lunch Invoice')).toBe(false);

    // Finance+Procurement employee CAN see company expense requests via GET /api/requests
    const capEmp = await createAuthedAgent(app, 'kiran.finproc@flowops.demo', DEMO_PASSWORD);
    const capAllRes = await capEmp.agent.get('/api/requests');
    expect(capAllRes.status).toBe(200);
    expect(capAllRes.body.data.requests.some((r) => r.title === 'Team Lunch Invoice')).toBe(true);
  });

  it('allows employee-role operational capability holders as specific member approvers while blocking plain employees & unauthorized HR on Expense', async () => {
    const seeded = await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);

    // Add a plain employee and a finance-capable employee
    const capEmpRes = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Meera Finance',
        email: 'meera.fin@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: ['finance'],
        department: 'Finance'
      });
    expect(capEmpRes.status).toBe(201);

    const plainUserRes = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Ravi Plain',
        email: 'ravi.plain@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: [],
        department: 'Engineering'
      });
    expect(plainUserRes.status).toBe(201);

    const expWf = await Workflow.findOne({
      organizationId: seeded.organization._id,
      workflowType: 'expense'
    }).lean();

    // Plain employee without capability must be rejected
    const badRes = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        approvalStages: [
          {
            stageId: 'plain_stage',
            name: 'Invalid Approver',
            order: 1,
            approver: { type: 'user', value: String(plainUserRes.body.data.member.userId) }
          }
        ]
      });
    expect(badRes.status).toBe(400);

    // HR member without allowHrApprover must still be rejected on Expense
    const hrRes = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        approvalStages: [
          {
            stageId: 'hr_stage',
            name: 'HR Not Allowed',
            order: 1,
            approver: { type: 'user', value: String(seeded.users.hr._id) }
          }
        ]
      });
    expect(hrRes.status).toBe(400);

    // Employee-role member with Finance capability is accepted
    const goodRes = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        approvalStages: [
          {
            stageId: 'fin_member_stage',
            name: 'Finance Member Review',
            order: 1,
            approver: { type: 'user', value: String(capEmpRes.body.data.member.userId) },
            deadlineHours: 24,
            requireComment: true
          }
        ]
      });
    expect(goodRes.status).toBe(200);
    expect(goodRes.body.data.workflow.approvalStages[0].approver.value).toBe(
      String(capEmpRes.body.data.member.userId)
    );
  });

  it('enforces ApprovalTask dueAt from deadlineHours and requireComment during approval', async () => {
    const seeded = await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const manager = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const employee = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    const leaveWf = await Workflow.findOne({
      organizationId: seeded.organization._id,
      workflowType: 'leave'
    }).lean();

    // Publish graph workflow with deadlineHours=12 and requireComment=true
    const pubRes = await owner.agent
      .post(`/api/workflows/${leaveWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 't1', type: 'trigger', label: 'Submitted', position: { x: 0, y: 0 }, config: { event: 'leave_submitted' } },
            {
              id: 'a1',
              type: 'approval',
              label: 'Manager Mandatory Note',
              position: { x: 200, y: 0 },
              config: {
                stageName: 'Manager Mandatory Note',
                approver: { type: 'reporting_manager', value: 'manager' },
                deadlineHours: 12,
                requireComment: true,
                rejectionBehavior: 'reject_workflow'
              }
            },
            { id: 'e_ok', type: 'end', label: 'Approved', position: { x: 400, y: 0 }, config: { outcome: 'approved' } }
          ],
          edges: [
            { id: 'ed1', source: 't1', target: 'a1' },
            { id: 'ed2', source: 'a1', target: 'e_ok', sourceHandle: 'approved', label: 'Approved' }
          ]
        }
      });
    expect(pubRes.status).toBe(200);

    const startDt = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const endDt = new Date(Date.now() + 11 * 86400000).toISOString().slice(0, 10);

    const submitRes = await employee.agent
      .post('/api/requests')
      .set('x-csrf-token', employee.csrfToken)
      .send({
        requestType: 'leave',
        leaveType: 'annual',
        startDate: startDt,
        endDate: endDt,
        reason: 'Summer family trip'
      });
    expect(submitRes.status).toBe(201);

    const task = await ApprovalTask.findOne({ requestId: submitRes.body.data.request._id });
    expect(task).toBeTruthy();
    expect(task.requireComment).toBe(true);
    expect(task.dueAt).toBeTruthy();
    const diffHours = (new Date(task.dueAt).getTime() - new Date(task.createdAt).getTime()) / (1000 * 60 * 60);
    expect(diffHours).toBeGreaterThan(11.5);
    expect(diffHours).toBeLessThan(12.5);

    // Blank comment should fail with 400 when requireComment is true
    const emptyApprove = await manager.agent
      .post(`/api/approvals/${task._id}/approve`)
      .set('x-csrf-token', manager.csrfToken)
      .send({ comment: '   ' });
    expect(emptyApprove.status).toBe(400);

    // Non-empty comment should succeed
    const validApprove = await manager.agent
      .post(`/api/approvals/${task._id}/approve`)
      .set('x-csrf-token', manager.csrfToken)
      .send({ comment: 'Verified team bandwidth, approved.' });
    expect(validApprove.status).toBe(200);
    expect(validApprove.body.data.task.status).toBe('approved');
  });

  it('routes post-approval Finance & Procurement work to configured default owners and includes dashboard queue metrics', async () => {
    const seeded = await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const manager = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const employee = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Create two Finance-capable users and two Procurement-capable users
    const finPrimary = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Primary Finance',
        email: 'fin.primary@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: ['finance']
      });
    const finBackup = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Backup Finance',
        email: 'fin.backup@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: ['finance']
      });
    const procPrimary = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'Primary Procurement',
        email: 'proc.primary@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: ['procurement']
      });
    const plainEmp = await owner.agent
      .post('/api/organizations/members')
      .set('x-csrf-token', owner.csrfToken)
      .send({
        name: 'No Cap',
        email: 'nocap@flowops.demo',
        password: DEMO_PASSWORD,
        role: 'employee',
        capabilities: []
      });

    const [expWf, purWf] = await Promise.all([
      Workflow.findOne({ organizationId: seeded.organization._id, workflowType: 'expense' }).lean(),
      Workflow.findOne({ organizationId: seeded.organization._id, workflowType: 'purchase' }).lean()
    ]);

    // Reject configuring a non-capability member as default Finance processor
    const invalidDef = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        config: { defaultFinanceAssigneeMembershipId: plainEmp.body.data.member._id },
        approvalStages: [
          { stageId: 'mgr', name: 'Manager', order: 1, approver: { type: 'reporting_manager', value: 'manager' } }
        ]
      });
    expect(invalidDef.status).toBe(400);

    // Configure default Finance processor on Expense and default Procurement owner on Purchase
    const expCfg = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        config: { defaultFinanceAssigneeMembershipId: finPrimary.body.data.member._id },
        approvalStages: [
          { stageId: 'mgr', name: 'Manager', order: 1, approver: { type: 'reporting_manager', value: 'manager' } }
        ]
      });
    expect(expCfg.status).toBe(200);

    const purCfg = await owner.agent
      .post(`/api/workflows/${purWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        config: { defaultProcurementAssigneeMembershipId: procPrimary.body.data.member._id },
        approvalStages: [
          { stageId: 'mgr', name: 'Manager', order: 1, approver: { type: 'reporting_manager', value: 'manager' } }
        ]
      });
    expect(purCfg.status).toBe(200);

    // Employee submits Expense and Purchase
    const expReq = await employee.agent
      .post('/api/requests')
      .set('x-csrf-token', employee.csrfToken)
      .send({
        requestType: 'expense',
        expenseTitle: 'Cloud Sandbox Fee',
        expenseCategory: 'software',
        amount: 2400,
        expenseDate: '2026-06-12',
        description: 'Monthly cloud sandbox usage'
      });
    expect(expReq.status).toBe(201);

    const purReq = await employee.agent
      .post('/api/requests')
      .set('x-csrf-token', employee.csrfToken)
      .send({
        requestType: 'purchase',
        itemName: 'Ergonomic Keyboard',
        category: 'hardware',
        quantity: 1,
        estimatedCost: 4200,
        businessJustification: 'Developer workstation setup'
      });
    expect(purReq.status).toBe(201);

    const [expTask, purTask] = await Promise.all([
      ApprovalTask.findOne({ requestId: expReq.body.data.request._id }),
      ApprovalTask.findOne({ requestId: purReq.body.data.request._id })
    ]);

    await manager.agent
      .post(`/api/approvals/${expTask._id}/approve`)
      .set('x-csrf-token', manager.csrfToken)
      .send({ comment: 'Approved expense' });
    await manager.agent
      .post(`/api/approvals/${purTask._id}/approve`)
      .set('x-csrf-token', manager.csrfToken)
      .send({ comment: 'Approved purchase' });

    const savedExp = await Request.findById(expReq.body.data.request._id).lean();
    expect(String(savedExp.expenseLifecycle.assignedFinanceMembershipId)).toBe(
      String(finPrimary.body.data.member._id)
    );
    expect(String(savedExp.expenseLifecycle.assignedFinanceUserId)).toBe(
      String(finPrimary.body.data.member.userId)
    );

    const savedPur = await Request.findById(purReq.body.data.request._id).lean();
    expect(String(savedPur.purchaseLifecycle.assignedProcurementMembershipId)).toBe(
      String(procPrimary.body.data.member._id)
    );
    expect(String(savedPur.purchaseLifecycle.assignedProcurementUserId)).toBe(
      String(procPrimary.body.data.member.userId)
    );

    // Backup Finance should NOT receive direct default-assigned queue notification
    const primaryNotif = await Notification.findOne({
      recipientId: finPrimary.body.data.member.userId,
      type: 'finance_queue_assigned'
    });
    const backupNotif = await Notification.findOne({
      recipientId: finBackup.body.data.member.userId,
      type: 'finance_queue_assigned'
    });
    expect(primaryNotif).toBeTruthy();
    expect(backupNotif).toBeNull();

    // Dashboard includes operationalQueues for capability user
    const finAgent = await createAuthedAgent(app, 'fin.primary@flowops.demo', DEMO_PASSWORD);
    const dashRes = await finAgent.agent.get('/api/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.operationalQueues?.finance?.pendingFinanceQueue).toBe(1);
    expect(dashRes.body.data.operationalQueues?.finance?.assignedToMeFinance).toBe(1);
  });

  it('keeps Linear & Graph publishing consistent without overwriting linear stages or leaking stale graphs, and preserves execution snapshots', async () => {
    const seeded = await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const employee = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    const expWf = await Workflow.findOne({
      organizationId: seeded.organization._id,
      workflowType: 'expense'
    }).lean();
    const originalStages = expWf.approvalStages;

    // 1. Publish Graph -> must preserve linear approvalStages untouched
    const graphPub = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'graph',
        graph: {
          nodes: [
            { id: 't', type: 'trigger', label: 'Start', position: { x: 0, y: 0 }, config: { event: 'expense_submitted' } },
            {
              id: 'a',
              type: 'approval',
              label: 'Graph Only Review',
              position: { x: 200, y: 0 },
              config: { approver: { type: 'reporting_manager', value: 'manager' } }
            },
            { id: 'e', type: 'end', label: 'Done', position: { x: 400, y: 0 }, config: { outcome: 'approved' } }
          ],
          edges: [
            { id: 'e1', source: 't', target: 'a' },
            { id: 'e2', source: 'a', target: 'e', sourceHandle: 'approved' }
          ]
        }
      });
    expect(graphPub.status).toBe(200);
    expect(graphPub.body.data.workflow.executionMode).toBe('graph');
    expect(graphPub.body.data.workflow.approvalStages.map((s) => s.stageId)).toEqual(
      originalStages.map((s) => s.stageId)
    );

    // Submit request while Graph is active -> captures Graph snapshot
    const reqWhileGraph = await employee.agent
      .post('/api/requests')
      .set('x-csrf-token', employee.csrfToken)
      .send({
        requestType: 'expense',
        expenseTitle: 'Graph Snapshot Expense',
        expenseCategory: 'travel',
        amount: 900,
        expenseDate: '2026-06-15',
        description: 'Cab ride to client site'
      });
    expect(reqWhileGraph.status).toBe(201);

    // 2. Publish Linear -> clears stale published graph and sets executionMode='linear'
    const linearPub = await owner.agent
      .post(`/api/workflows/${expWf._id}/publish`)
      .set('x-csrf-token', owner.csrfToken)
      .send({
        executionMode: 'linear',
        approvalStages: [
          { stageId: 'lin_mgr', name: 'Linear Manager Only', order: 1, approver: { type: 'reporting_manager', value: 'manager' } }
        ]
      });
    expect(linearPub.status).toBe(200);
    expect(linearPub.body.data.workflow.executionMode).toBe('linear');
    expect(linearPub.body.data.workflow.graph.nodes).toEqual([]);

    // Older execution keeps its captured Graph snapshot untouched
    const olderExecution = await WorkflowExecution.findById(reqWhileGraph.body.data.request.executionId).lean();
    expect(olderExecution.workflowSnapshot.executionMode).toBe('graph');
    expect(olderExecution.workflowSnapshot.graph.nodes.some((n) => n.label === 'Graph Only Review')).toBe(true);
  });

  it('validates extended currency presets & custom 3-letter ISO currency codes', async () => {
    await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);

    const gbpRes = await owner.agent
      .patch('/api/organizations/current')
      .set('x-csrf-token', owner.csrfToken)
      .send({ currency: 'GBP' });
    expect(gbpRes.status).toBe(200);
    expect(gbpRes.body.data.organization.currency).toBe('GBP');

    const customIsoRes = await owner.agent
      .patch('/api/organizations/current')
      .set('x-csrf-token', owner.csrfToken)
      .send({ currency: 'jpy' });
    expect(customIsoRes.status).toBe(200);
    expect(customIsoRes.body.data.organization.currency).toBe('JPY');

    const invalidRes = await owner.agent
      .patch('/api/organizations/current')
      .set('x-csrf-token', owner.csrfToken)
      .send({ currency: 'US1' });
    expect(invalidRes.status).toBe(400);
  });

  it('handles pre-Phase-2 legacy expenses safely without classifying in_review as paid/pending_payment and supports dry-run migration', async () => {
    const seeded = await seedDemoData();
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);

    // Give admin Finance capability to access Finance endpoints
    await Membership.findOneAndUpdate(
      { organizationId: seeded.organization._id, userId: seeded.users.admin._id },
      { $set: { capabilities: ['finance'] } }
    );
    const fin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);

    const expWf = await Workflow.findOne({
      organizationId: seeded.organization._id,
      workflowType: 'expense'
    }).lean();

    // Insert legacy in_review and rejected expenses lacking expenseLifecycle
    const legacyInReview = await Request.create({
      organizationId: seeded.organization._id,
      requesterId: seeded.users.employee._id,
      workflowId: expWf._id,
      requestType: 'expense',
      title: 'Legacy In Review Travel',
      status: 'in_review',
      currentStage: 'manager_approval',
      payload: {
        expenseTitle: 'Legacy In Review Travel',
        expenseCategory: 'travel',
        amount: 3200,
        expenseDate: '2026-04-01',
        description: 'Legacy trip expense'
      }
    });

    const legacyRejected = await Request.create({
      organizationId: seeded.organization._id,
      requesterId: seeded.users.employee._id,
      workflowId: expWf._id,
      requestType: 'expense',
      title: 'Legacy Rejected Expense',
      status: 'rejected',
      currentStage: 'rejected',
      payload: {
        expenseTitle: 'Legacy Rejected Expense',
        expenseCategory: 'other',
        amount: 1500,
        expenseDate: '2026-04-02',
        description: 'Rejected before Phase 2'
      }
    });

    const dashRes = await fin.agent.get('/api/finance/dashboard');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.paidReimbursements).toBe(0);
    expect(dashRes.body.data.metrics.pendingReimbursements).toBe(0);
    expect(dashRes.body.data.metrics.rejectedExpenses).toBe(2);

    const listRes = await fin.agent.get('/api/finance/expenses');
    expect(listRes.status).toBe(200);
    const foundInReview = listRes.body.data.expenses.find((r) => r._id === String(legacyInReview._id));
    expect(foundInReview.status).toBe('in_review');
    expect(foundInReview.expenseLifecycle.approvalStatus).toBe('waiting_for_approval');
    expect(foundInReview.expenseLifecycle.reimbursementStatus).toBe('not_eligible');

    // Dry run should NOT mutate DB
    const dryReport = await migrateLegacyExpenses({
      dryRun: true,
      organizationId: seeded.organization._id
    });
    expect(dryReport.dryRun).toBe(true);
    expect(dryReport.inReviewPrepared).toBe(1);
    expect(dryReport.skippedTerminal).toBe(1);

    const untouchedCheck = await Request.findById(legacyInReview._id).lean();
    expect(untouchedCheck.expenseLifecycle).toBeUndefined();

    // Apply mode initializes in_review as not_eligible and leaves rejected untouched
    const applyReport = await migrateLegacyExpenses({
      dryRun: false,
      organizationId: seeded.organization._id
    });
    expect(applyReport.inReviewPrepared).toBe(1);
    expect(applyReport.skippedTerminal).toBe(1);

    const afterInReview = await Request.findById(legacyInReview._id).lean();
    expect(afterInReview.status).toBe('in_review');
    expect(afterInReview.expenseLifecycle.reimbursementStatus).toBe('not_eligible');

    const afterRejected = await Request.findById(legacyRejected._id).lean();
    expect(afterRejected.expenseLifecycle).toBeUndefined();

    // Idempotent second run finds 0 remaining candidates
    const secondRun = await migrateLegacyExpenses({
      dryRun: false,
      organizationId: seeded.organization._id
    });
    expect(secondRun.inReviewPrepared).toBe(0);
    expect(secondRun.approvedQueued).toBe(0);
  });
});
