import bcrypt from 'bcrypt';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import User from '../models/User.js';
import Organization from '../models/Organization.js';
import Membership from '../models/Membership.js';
import Workflow from '../models/Workflow.js';
import Request from '../models/Request.js';
import WorkflowExecution from '../models/WorkflowExecution.js';
import ApprovalTask from '../models/ApprovalTask.js';
import Notification from '../models/Notification.js';
import ActivityLog from '../models/ActivityLog.js';
import { provisionDefaultWorkflows, LEAVE_WORKFLOW_STEPS } from '../engine/workflowDefinitions.js';
import { submitRequest } from '../services/request.service.js';
import { processApprovalDecision } from '../services/approval.service.js';

export const DEMO_PASSWORD = 'DemoUser@123';

export function assertDemoSeedAllowed() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Demo seeding and workspace reset are disabled when NODE_ENV=production to protect live data.'
    );
  }
}

export async function seedDemoData({ reset = false } = {}) {
  assertDemoSeedAllowed();
  const existingOrg = await Organization.findOne({ slug: 'techsolutions-pvt-ltd' });

  if (existingOrg && reset) {
    const orgId = existingOrg._id;
    const memberships = await Membership.find({ organizationId: orgId }).select('userId').lean();
    const userIds = memberships.map((m) => m.userId);

    await Promise.all([
      ActivityLog.deleteMany({ organizationId: orgId }),
      Notification.deleteMany({ organizationId: orgId }),
      ApprovalTask.deleteMany({ organizationId: orgId }),
      WorkflowExecution.deleteMany({ organizationId: orgId }),
      Request.deleteMany({ organizationId: orgId }),
      Workflow.deleteMany({ organizationId: orgId }),
      Membership.deleteMany({ organizationId: orgId }),
      Organization.deleteOne({ _id: orgId }),
      User.deleteMany({ _id: { $in: userIds } })
    ]);
    console.log('[seed] Cleared previous TechSolutions Pvt Ltd demo data');
  } else if (existingOrg && !reset) {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const hrUser = await User.findOneAndUpdate(
      { email: 'hr@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Meera Nair',
          email: 'hr@flowops.demo',
          passwordHash,
          jobTitle: 'HR Manager',
          isActive: true
        }
      },
      { upsert: true, new: true }
    );
    await Membership.findOneAndUpdate(
      { userId: hrUser._id, organizationId: existingOrg._id },
      {
        $setOnInsert: {
          userId: hrUser._id,
          organizationId: existingOrg._id,
          role: 'hr',
          department: 'Human Resources',
          managerId: existingOrg.ownerId,
          status: 'active'
        }
      },
      { upsert: true, new: true }
    );

    const leaveWf = await Workflow.findOne({
      organizationId: existingOrg._id,
      workflowType: 'leave'
    });
    if (leaveWf && !leaveWf.steps?.some((s) => s.stepId === 'approval_hr')) {
      leaveWf.steps = LEAVE_WORKFLOW_STEPS;
      if (!leaveWf.config?.approvalMode) {
        leaveWf.config.approvalMode = 'manager_only';
      }
      if (!leaveWf.config?.allowedLeaveTypes?.length) {
        leaveWf.config.allowedLeaveTypes = ['annual', 'sick', 'casual', 'unpaid', 'parental'];
      }
      await leaveWf.save();
    }

    console.log('[seed] Demo organization TechSolutions Pvt Ltd already exists. Skipping duplicate creation.');
    console.log('[seed] Run with --reset (npm run seed:reset) to recreate demo data from scratch.');
    return { skipped: true, organization: existingOrg };
  }

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const [owner, admin, hr, manager, employee] = await Promise.all([
    User.findOneAndUpdate(
      { email: 'owner@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Aarav Mehta',
          email: 'owner@flowops.demo',
          passwordHash,
          jobTitle: 'Founder & CEO',
          isActive: true
        }
      },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { email: 'admin@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Priya Sharma',
          email: 'admin@flowops.demo',
          passwordHash,
          jobTitle: 'Operations Admin',
          isActive: true
        }
      },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { email: 'hr@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Meera Nair',
          email: 'hr@flowops.demo',
          passwordHash,
          jobTitle: 'HR Manager',
          isActive: true
        }
      },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { email: 'manager@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Rohan Verma',
          email: 'manager@flowops.demo',
          passwordHash,
          jobTitle: 'Engineering Manager',
          isActive: true
        }
      },
      { upsert: true, new: true }
    ),
    User.findOneAndUpdate(
      { email: 'employee@flowops.demo' },
      {
        $setOnInsert: {
          name: 'Neha Kapoor',
          email: 'employee@flowops.demo',
          passwordHash,
          jobTitle: 'Software Engineer',
          isActive: true
        }
      },
      { upsert: true, new: true }
    )
  ]);

  const organization = await Organization.create({
    name: 'TechSolutions Pvt Ltd',
    slug: 'techsolutions-pvt-ltd',
    industry: 'Software & IT Services',
    currency: 'INR',
    ownerId: owner._id,
    settings: {
      expenseEscalationThreshold: 10000,
      leaveAdvanceNoticeDays: 0
    }
  });

  const [ownerMem, adminMem, hrMem, managerMem, employeeMem] = await Promise.all([
    Membership.create({
      userId: owner._id,
      organizationId: organization._id,
      role: 'owner',
      department: 'Executive',
      status: 'active'
    }),
    Membership.create({
      userId: admin._id,
      organizationId: organization._id,
      role: 'admin',
      department: 'Operations',
      managerId: owner._id,
      status: 'active'
    }),
    Membership.create({
      userId: hr._id,
      organizationId: organization._id,
      role: 'hr',
      department: 'Human Resources',
      managerId: owner._id,
      status: 'active'
    }),
    Membership.create({
      userId: manager._id,
      organizationId: organization._id,
      role: 'manager',
      department: 'Engineering',
      managerId: admin._id,
      status: 'active'
    }),
    Membership.create({
      userId: employee._id,
      organizationId: organization._id,
      role: 'employee',
      department: 'Engineering',
      managerId: manager._id,
      status: 'active'
    })
  ]);

  await provisionDefaultWorkflows(organization._id, owner._id, 10000);

  // Seed realistic sample requests spanning pending, approved, escalated, and rejected flows
  const futureDate = (daysAhead) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    return d.toISOString().slice(0, 10);
  };

  // 1. Approved leave request
  const leave1 = await submitRequest({
    organizationId: organization._id,
    requester: employee,
    membership: employeeMem,
    requestType: 'leave',
    rawPayload: {
      leaveType: 'annual',
      startDate: futureDate(7),
      endDate: futureDate(9),
      reason: 'Family travel out of town',
      comments: 'Handover notes shared with the backend squad.'
    }
  });
  const leave1Task = await ApprovalTask.findOne({ requestId: leave1.request._id });
  await processApprovalDecision({
    organizationId: organization._id,
    taskId: leave1Task._id,
    actor: manager,
    membership: managerMem,
    decision: 'approved',
    comment: 'Approved. Enjoy your time off.'
  });

  // 2. Pending expense below threshold (₹4,500) awaiting manager review
  await submitRequest({
    organizationId: organization._id,
    requester: employee,
    membership: employeeMem,
    requestType: 'expense',
    rawPayload: {
      expenseTitle: 'Team Sprint Lunch & Client Workshop',
      expenseCategory: 'meals',
      amount: 4500,
      expenseDate: futureDate(-2),
      description: 'Working lunch for 5 engineers during Q4 architecture review.'
    }
  });

  // 3. Escalated expense >= ₹10,000 awaiting Owner/Admin sign-off after Manager approval
  const escalatedExpense = await submitRequest({
    organizationId: organization._id,
    requester: employee,
    membership: employeeMem,
    requestType: 'expense',
    rawPayload: {
      expenseTitle: 'Annual Cloud & Monitoring Conference Pass',
      expenseCategory: 'travel',
      amount: 14500,
      expenseDate: futureDate(-1),
      description: 'Conference registration and train booking for Bengaluru DevOps Summit.'
    }
  });
  const expTask1 = await ApprovalTask.findOne({ requestId: escalatedExpense.request._id });
  await processApprovalDecision({
    organizationId: organization._id,
    taskId: expTask1._id,
    actor: manager,
    membership: managerMem,
    decision: 'approved',
    comment: 'Relevant to our observability roadmap. Escalating for executive approval.'
  });

  // 4. Rejected expense request
  const rejectedExpense = await submitRequest({
    organizationId: organization._id,
    requester: employee,
    membership: employeeMem,
    requestType: 'expense',
    rawPayload: {
      expenseTitle: 'Unscheduled Desk Monitor Upgrade',
      expenseCategory: 'equipment',
      amount: 18500,
      expenseDate: futureDate(-4),
      description: 'Dual 4K monitor purchase.'
    }
  });
  const rejTask = await ApprovalTask.findOne({ requestId: rejectedExpense.request._id });
  await processApprovalDecision({
    organizationId: organization._id,
    taskId: rejTask._id,
    actor: manager,
    membership: managerMem,
    decision: 'rejected',
    comment: 'Please submit hardware equipment requests via the Purchase Request workflow after IT inventory check.'
  });

  // 5. Pending leave request awaiting manager action
  await submitRequest({
    organizationId: organization._id,
    requester: employee,
    membership: employeeMem,
    requestType: 'leave',
    rawPayload: {
      leaveType: 'casual',
      startDate: futureDate(14),
      endDate: futureDate(15),
      reason: 'Personal appointment and bank documentation',
      comments: ''
    }
  });

  console.log('[seed] Created TechSolutions Pvt Ltd with 5 demo users, 3 workflows, and 5 sample requests.');
  console.log('[seed] Demo credentials (password: ' + DEMO_PASSWORD + '):');
  console.log('  Owner:    owner@flowops.demo');
  console.log('  Admin:    admin@flowops.demo');
  console.log('  HR:       hr@flowops.demo');
  console.log('  Manager:  manager@flowops.demo');
  console.log('  Employee: employee@flowops.demo');

  return {
    skipped: false,
    organization,
    users: { owner, admin, hr, manager, employee },
    memberships: { ownerMem, adminMem, hrMem, managerMem, employeeMem }
  };
}

// Run directly when invoked via CLI
const isDirectRun =
  process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/seed/seedDemo.js');

if (isDirectRun) {
  try {
    assertDemoSeedAllowed();
  } catch (err) {
    console.error('[seed] Blocked:', err.message);
    process.exit(1);
  }

  const reset = process.argv.includes('--reset');
  connectDatabase()
    .then(() => seedDemoData({ reset }))
    .then(() => disconnectDatabase())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] Failed:', err.message || err);
      process.exit(1);
    });
}
