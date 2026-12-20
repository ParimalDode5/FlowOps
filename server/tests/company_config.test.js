import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import app from '../src/app.js';
import {
  startTestDb,
  clearTestDb,
  stopTestDb,
  createAuthedAgent,
  extractCookieValue
} from './setup.js';
import { seedDemoData, DEMO_PASSWORD } from '../src/seed/seedDemo.js';
import Workflow from '../src/models/Workflow.js';
import Membership from '../src/models/Membership.js';
import WorkflowExecution from '../src/models/WorkflowExecution.js';
import { migrateOrganizationWorkflows } from '../src/services/workflow.service.js';

async function registerOrg({ name, email, organizationName }) {
  const agent = request.agent(app);
  const regRes = await agent.post('/api/auth/register').send({
    name,
    email,
    password: 'Password@123',
    organizationName,
    industry: 'Software'
  });
  expect(regRes.status).toBe(201);
  const csrfToken = extractCookieValue(regRes.headers['set-cookie'], 'flowops_csrf');
  return {
    agent,
    csrfToken,
    data: regRes.body.data
  };
}

describe('Company-Specific Workflow Configuration, Versioning & Isolation', () => {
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

  it('enforces role-specific configuration permissions and cross-organization isolation', async () => {
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const hr = await createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);

    const wfRes = await owner.agent.get('/api/workflows');
    expect(wfRes.status).toBe(200);
    const workflows = wfRes.body.data.workflows;
    const leaveWf = workflows.find((w) => w.workflowType === 'leave');
    const expenseWf = workflows.find((w) => w.workflowType === 'expense');
    const purchaseWf = workflows.find((w) => w.workflowType === 'purchase');

    // Employee and Manager cannot save draft or publish any workflow
    for (const actor of [emp, mgr]) {
      const draftBlocked = await actor.agent
        .patch(`/api/workflows/${leaveWf._id}/draft`)
        .set('X-CSRF-Token', actor.csrfToken)
        .send({ name: 'Hijacked Leave' });
      expect(draftBlocked.status).toBe(403);

      const pubBlocked = await actor.agent
        .post(`/api/workflows/${expenseWf._id}/publish`)
        .set('X-CSRF-Token', actor.csrfToken)
        .send({});
      expect(pubBlocked.status).toBe(403);
    }

    // HR can draft/publish Leave, but is blocked from Expense and Purchase
    const hrLeaveDraft = await hr.agent
      .patch(`/api/workflows/${leaveWf._id}/draft`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ name: 'HR Configured Leave' });
    expect(hrLeaveDraft.status).toBe(200);

    const hrExpenseBlocked = await hr.agent
      .patch(`/api/workflows/${expenseWf._id}/draft`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({ name: 'HR Expense Hack' });
    expect(hrExpenseBlocked.status).toBe(403);

    const hrPurchaseBlocked = await hr.agent
      .post(`/api/workflows/${purchaseWf._id}/publish`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({});
    expect(hrPurchaseBlocked.status).toBe(403);

    // Admin can draft/publish Expense and Purchase, but is blocked from Leave config
    const adminLeaveBlocked = await admin.agent
      .patch(`/api/workflows/${leaveWf._id}/draft`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'Admin Leave Hack' });
    expect(adminLeaveBlocked.status).toBe(403);

    const adminExpenseDraft = await admin.agent
      .patch(`/api/workflows/${expenseWf._id}/draft`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ name: 'Admin Expense Flow' });
    expect(adminExpenseDraft.status).toBe(200);

    // Owner can manage all three
    const ownerPubLeave = await owner.agent
      .post(`/api/workflows/${leaveWf._id}/publish`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({});
    expect(ownerPubLeave.status).toBe(200);

    // Organization B cannot view or modify Organization A workflows
    const orgB = await registerOrg({
      name: 'Org B Owner',
      email: 'ownerB@example.com',
      organizationName: 'BetaCorp Systems'
    });
    const crossRead = await orgB.agent.get(`/api/workflows/${expenseWf._id}`);
    expect(crossRead.status).toBe(404);

    const crossDraft = await orgB.agent
      .patch(`/api/workflows/${expenseWf._id}/draft`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({ name: 'Cross-Tenant Tamper' });
    expect(crossDraft.status).toBe(404);
  });

  it('supports custom leave types, rejects disabled types, and enforces document rules', async () => {
    const hr = await createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    const wfRes = await hr.agent.get('/api/workflows');
    const leaveWf = wfRes.body.data.workflows.find((w) => w.workflowType === 'leave');

    const updatedLeaveTypes = [
      ...leaveWf.config.leaveTypes.map((lt) =>
        lt.key === 'unpaid' ? { ...lt, enabled: false } : lt
      ),
      {
        key: 'sabbatical',
        name: 'Sabbatical Leave',
        description: 'Extended research or study break',
        enabled: true,
        requiresDocument: false,
        documentRequiredAfterDays: 4
      }
    ];

    const pubRes = await hr.agent
      .post(`/api/workflows/${leaveWf._id}/publish`)
      .set('X-CSRF-Token', hr.csrfToken)
      .send({
        config: {
          ...leaveWf.config,
          leaveTypes: updatedLeaveTypes,
          allowedLeaveTypes: updatedLeaveTypes.filter((lt) => lt.enabled).map((lt) => lt.key)
        }
      });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.workflow.config.leaveTypes.some((lt) => lt.key === 'sabbatical')).toBe(true);

    // Disabled leave type rejected
    const disabledRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'unpaid',
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          reason: 'Personal errands'
        }
      });
    expect(disabledRes.status).toBe(400);
    expect(disabledRes.body.message).toMatch(/disabled or not available/i);

    // 5-day leave without document rejected when documentRequiredAfterDays = 4
    const missingDocRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'sabbatical',
          startDate: '2026-12-22',
          endDate: '2026-12-27',
          reason: 'Research fellowship workshop'
        }
      });
    expect(missingDocRes.status).toBe(400);
    expect(missingDocRes.body.message).toMatch(/supporting document/i);

    // 2-day custom sabbatical works
    const customOkRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'sabbatical',
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          reason: 'Academic conference attendance'
        }
      });
    expect(customOkRes.status).toBe(201);
    expect(customOkRes.body.data.request.payload.leaveType).toBe('sabbatical');
  });

  it('isolates expense & purchase thresholds per org, evaluates conditional stages, and assigns specific member approvers', async () => {
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);

    // Create Organization B with completely different threshold (5000 -> Manager then Admin)
    const orgB = await registerOrg({
      name: 'Org B Owner',
      email: 'orgb_owner@example.com',
      organizationName: 'Company B Logistics'
    });
    const orgBWfs = (await orgB.agent.get('/api/workflows')).body.data.workflows;
    const orgBExpense = orgBWfs.find((w) => w.workflowType === 'expense');

    const orgBPub = await orgB.agent
      .post(`/api/workflows/${orgBExpense._id}/publish`)
      .set('X-CSRF-Token', orgB.csrfToken)
      .send({
        config: {
          ...orgBExpense.config,
          escalationThreshold: 5000
        },
        approvalStages: [
          {
            stageId: 'mgr_stage',
            name: 'Reporting Manager',
            order: 1,
            approver: { type: 'reporting_manager', value: 'reporting_manager' },
            required: true
          },
          {
            stageId: 'admin_stage',
            name: 'Admin Finance Review',
            order: 2,
            approver: { type: 'role', value: 'admin' },
            condition: { enabled: true, field: 'amount', operator: 'gte', value: 5000 },
            required: true
          }
        ]
      });
    expect(orgBPub.status).toBe(200);

    // Meanwhile in TechSolutions (Org A), update Purchase workflow:
    // Stage 1: Reporting Manager (unconditional)
    // Stage 2: Specific Admin member when estimatedCost >= 25000
    // Also set maxPurchaseAmount = 100000 and quotationRequiredAbove = 50000
    const orgAWfs = (await admin.agent.get('/api/workflows')).body.data.workflows;
    const orgAExpense = orgAWfs.find((w) => w.workflowType === 'expense');
    const orgAPurchase = orgAWfs.find((w) => w.workflowType === 'purchase');
    expect(orgAExpense.config.escalationThreshold).toBe(10000); // Org B change did not touch Org A

    const pubPurchase = await admin.agent
      .post(`/api/workflows/${orgAPurchase._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        config: {
          ...orgAPurchase.config,
          escalationThreshold: 25000,
          maxPurchaseAmount: 100000,
          quotationRequirement: 'above_threshold',
          quotationRequiredAboveAmount: 50000,
          purchaseCategories: [
            ...orgAPurchase.config.purchaseCategories,
            { key: 'cloud_infra', name: 'Cloud Infrastructure', enabled: true }
          ]
        },
        approvalStages: [
          {
            stageId: 'purchase_mgr',
            name: 'Reporting Manager Review',
            order: 1,
            approver: { type: 'reporting_manager', value: 'reporting_manager' },
            required: true
          },
          {
            stageId: 'purchase_specific_owner',
            name: 'Specific Owner Escalation',
            order: 2,
            approver: { type: 'user', value: owner.data.user._id },
            condition: { enabled: true, field: 'estimatedCost', operator: 'gte', value: 25000 },
            required: true
          }
        ]
      });
    expect(pubPurchase.status).toBe(200);

    // Exceeding maxPurchaseAmount (120000 > 100000) is blocked
    const overLimit = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'GPU Server Cluster',
          category: 'cloud_infra',
          quantity: 1,
          estimatedCost: 120000,
          businessJustification: 'Training ML models'
        }
      });
    expect(overLimit.status).toBe(400);

    // Exceeding quotationRequiredAbove (60000 >= 50000) without quotation attachment is blocked
    const missingQuote = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'Dedicated Rack',
          category: 'cloud_infra',
          quantity: 1,
          estimatedCost: 60000,
          businessJustification: 'Dedicated staging environment'
        }
      });
    expect(missingQuote.status).toBe(400);
    expect(missingQuote.body.message).toMatch(/quotation/i);

    // Submit ₹30,000 purchase (>= 25k escalation, < 50k quote threshold)
    const submitRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'purchase',
        payload: {
          itemName: 'Reserved DB Instance',
          category: 'cloud_infra',
          quantity: 1,
          estimatedCost: 30000,
          businessJustification: 'Production database capacity'
        }
      });
    expect(submitRes.status).toBe(201);
    const reqId = submitRes.body.data.request._id;

    // Reporting manager approves stage 1 -> specific Owner user receives stage 2 task
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const stage1Task = mgrTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(reqId));
    expect(stage1Task).toBeTruthy();
    expect(stage1Task.assignmentType).toBe('reporting_manager');

    const app1 = await mgr.agent
      .post(`/api/approvals/${stage1Task._id}/approve`)
      .set('X-CSRF-Token', mgr.csrfToken)
      .send({ comment: 'Looks justified' });
    expect(app1.status).toBe(200);

    // Admin should NOT have a pending task because stage 2 targets specific owner user
    const adminTasks = await admin.agent.get('/api/approvals/my-tasks?status=pending');
    expect(adminTasks.body.data.tasks.some((t) => String(t.requestId._id) === String(reqId))).toBe(false);

    const ownerTasks = await owner.agent.get('/api/approvals/my-tasks?status=pending');
    const stage2Task = ownerTasks.body.data.tasks.find((t) => String(t.requestId._id) === String(reqId));
    expect(stage2Task).toBeTruthy();
    expect(stage2Task.assignmentType).toBe('user');

    const app2 = await owner.agent
      .post(`/api/approvals/${stage2Task._id}/approve`)
      .set('X-CSRF-Token', owner.csrfToken)
      .send({ comment: 'Approved by Owner' });
    expect(app2.status).toBe(200);
    expect(app2.body.data.execution.status).toBe('completed');
    expect(app2.body.data.task.requestId.status).toBe('approved');
  });

  it('rejects invalid workflow configurations and keeps draft changes isolated from live executions', async () => {
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);
    const mgr = await createAuthedAgent(app, 'manager@flowops.demo', DEMO_PASSWORD);
    const emp = await createAuthedAgent(app, 'employee@flowops.demo', DEMO_PASSWORD);
    const hr = await createAuthedAgent(app, 'hr@flowops.demo', DEMO_PASSWORD);

    const wfs = (await owner.agent.get('/api/workflows')).body.data.workflows;
    const expenseWf = wfs.find((w) => w.workflowType === 'expense');

    // Invalid: HR approver on expense without allowHrApprover
    const invalidHrPublish = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        approvalStages: [
          {
            stageId: 's1',
            name: 'HR Expense Check',
            order: 1,
            approver: { type: 'role', value: 'hr' },
            required: true
          }
        ]
      });
    expect(invalidHrPublish.status).toBe(400);

    // Invalid: non-org / fake user ID in specific member approver
    const fakeUserId = new mongoose.Types.ObjectId().toString();
    const invalidUserPublish = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        approvalStages: [
          {
            stageId: 's1',
            name: 'Ghost Member',
            order: 1,
            approver: { type: 'user', value: fakeUserId },
            required: true
          }
        ]
      });
    expect(invalidUserPublish.status).toBe(400);

    // Invalid: all stages conditional (no guaranteed path)
    const noGuaranteedPath = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        approvalStages: [
          {
            stageId: 's1',
            name: 'Conditional Only',
            order: 1,
            approver: { type: 'role', value: 'manager' },
            condition: { enabled: true, field: 'amount', operator: 'gte', value: 5000 },
            required: true
          }
        ]
      });
    expect(noGuaranteedPath.status).toBe(400);

    // Save draft with escalationThreshold = 2000 (published is still 10000 v1)
    const saveDraftRes = await admin.agent
      .patch(`/api/workflows/${expenseWf._id}/draft`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        config: { ...expenseWf.config, escalationThreshold: 2000 },
        approvalStages: [
          {
            stageId: 'm1',
            name: 'Manager',
            order: 1,
            approver: { type: 'reporting_manager', value: 'reporting_manager' },
            required: true
          },
          {
            stageId: 'o1',
            name: 'Owner Escalation',
            order: 2,
            approver: { type: 'role', value: 'owner' },
            condition: { enabled: true, field: 'amount', operator: 'gte', value: 2000 },
            required: true
          }
        ]
      });
    expect(saveDraftRes.status).toBe(200);
    expect(saveDraftRes.body.data.workflow.version).toBe(expenseWf.version);
    expect(saveDraftRes.body.data.workflow.draft.hasDraft).toBe(true);

    // Request submitted NOW for ₹4,000 must still use published v1 (threshold 10000 -> Manager only)
    const v1ReqRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Hotel Night Stay',
          expenseCategory: 'accommodation',
          amount: 4000,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Client visit lodging'
        }
      });
    expect(v1ReqRes.status).toBe(201);
    const v1Execution = v1ReqRes.body.data.execution;
    expect(v1Execution.workflowSnapshot.version).toBe(expenseWf.version);

    // Publish draft -> becomes v2
    const publishRes = await admin.agent
      .post(`/api/workflows/${expenseWf._id}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({});
    expect(publishRes.status).toBe(200);
    expect(publishRes.body.data.workflow.version).toBe(expenseWf.version + 1);
    expect(publishRes.body.data.workflow.versionHistory.length).toBeGreaterThanOrEqual(2);

    // Existing v1 request approved by manager completes immediately (uses its v1 snapshot, NOT v2)
    const mgrTasks = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const v1Task = mgrTasks.body.data.tasks.find(
      (t) => String(t.requestId._id) === String(v1ReqRes.body.data.request._id)
    );
    const v1Approve = await mgr.agent
      .post(`/api/approvals/${v1Task._id}/approve`)
      .set('X-CSRF-Token', mgr.csrfToken)
      .send({ comment: 'Approved under v1' });
    expect(v1Approve.status).toBe(200);
    expect(v1Approve.body.data.execution.status).toBe('completed');
    expect(v1Approve.body.data.task.requestId.status).toBe('approved');
    expect(v1Approve.body.data.execution.workflowSnapshot.version).toBe(expenseWf.version);

    // New request submitted after publish for ₹4,000 uses v2 (>= 2000 triggers Owner escalation)
    const v2ReqRes = await emp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', emp.csrfToken)
      .send({
        requestType: 'expense',
        payload: {
          expenseTitle: 'Flight Ticket',
          expenseCategory: 'travel',
          amount: 4000,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: 'Client pitch travel'
        }
      });
    expect(v2ReqRes.status).toBe(201);
    expect(v2ReqRes.body.data.execution.workflowSnapshot.version).toBe(expenseWf.version + 1);

    const mgrTasks2 = await mgr.agent.get('/api/approvals/my-tasks?status=pending');
    const v2Task = mgrTasks2.body.data.tasks.find(
      (t) => String(t.requestId._id) === String(v2ReqRes.body.data.request._id)
    );
    const v2MgrApprove = await mgr.agent
      .post(`/api/approvals/${v2Task._id}/approve`)
      .set('X-CSRF-Token', mgr.csrfToken)
      .send({ comment: 'Manager approved, should escalate to Owner under v2' });
    expect(v2MgrApprove.status).toBe(200);
    expect(v2MgrApprove.body.data.execution.status).toBe('waiting_for_approval');
    expect(v2MgrApprove.body.data.task.requestId.status).toBe('in_review');

    const ownerTasks = await owner.agent.get('/api/approvals/my-tasks?status=pending');
    expect(
      ownerTasks.body.data.tasks.some(
        (t) => String(t.requestId._id) === String(v2ReqRes.body.data.request._id)
      )
    ).toBe(true);
    expect(hr.data.user).toBeTruthy();
  });

  it('marks execution failed with helpful error when reporting manager is missing and safely migrates legacy workflows', async () => {
    const owner = await createAuthedAgent(app, 'owner@flowops.demo', DEMO_PASSWORD);
    const admin = await createAuthedAgent(app, 'admin@flowops.demo', DEMO_PASSWORD);

    // Add employee without reporting manager
    const addRes = await admin.agent
      .post('/api/organizations/members')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Unassigned Employee',
        email: 'unassigned_emp@flowops.demo',
        password: 'Password@123',
        role: 'employee',
        department: 'Operations',
        managerId: null
      });
    expect(addRes.status).toBe(201);

    const unassignedEmp = await createAuthedAgent(app, 'unassigned_emp@flowops.demo', 'Password@123');
    const submitRes = await unassignedEmp.agent
      .post('/api/requests')
      .set('X-CSRF-Token', unassignedEmp.csrfToken)
      .send({
        requestType: 'leave',
        payload: {
          leaveType: 'annual',
          startDate: '2026-12-28',
          endDate: '2026-12-29',
          reason: 'Holiday break'
        }
      });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.data.request.status).toBe('failed');
    expect(submitRes.body.data.execution.status).toBe('failed');
    expect(submitRes.body.data.execution.error?.message).toMatch(/reporting manager/i);

    const failedExec = await WorkflowExecution.findOne({
      requesterId: unassignedEmp.data.user._id,
      status: 'failed'
    });
    expect(failedExec).toBeTruthy();
    expect(failedExec.error?.message).toMatch(/reporting manager/i);

    // Test dry-run & idempotent workflow migration on a stripped legacy workflow
    const orgId = owner.data.organization._id;
    await Workflow.updateOne(
      { organizationId: orgId, workflowType: 'expense' },
      { $set: { approvalStages: [], versionHistory: [] } }
    );

    const dryRunRes = await migrateOrganizationWorkflows(orgId, owner.data.user._id, {
      dryRun: true
    });
    expect(dryRunRes.dryRun).toBe(true);
    expect(dryRunRes.migratedCount).toBe(0);
    expect(dryRunRes.wouldMigrateCount).toBe(1);
    expect(dryRunRes.changes[0].workflowType).toBe('expense');
    expect(dryRunRes.changes[0].fieldsToUpdate).toEqual(
      expect.arrayContaining(['approvalStages', 'versionHistory'])
    );
    const unchangedDuringDryRun = await Workflow.findOne({
      organizationId: orgId,
      workflowType: 'expense'
    });
    expect(unchangedDuringDryRun.approvalStages).toEqual([]);
    expect(unchangedDuringDryRun.versionHistory).toEqual([]);

    const mig1 = await migrateOrganizationWorkflows(orgId, owner.data.user._id);
    expect(mig1.dryRun).toBe(false);
    expect(mig1.migratedCount).toBe(1);
    const migratedExpense = await Workflow.findOne({ organizationId: orgId, workflowType: 'expense' });
    expect(migratedExpense.approvalStages.length).toBeGreaterThanOrEqual(2);
    expect(migratedExpense.versionHistory.length).toBeGreaterThanOrEqual(1);

    const mig2 = await migrateOrganizationWorkflows(orgId, owner.data.user._id);
    expect(mig2.migratedCount).toBe(0);
    expect(mig2.wouldMigrateCount).toBe(0);
    expect(await Membership.countDocuments({ organizationId: orgId })).toBeGreaterThan(0);
  });
});
