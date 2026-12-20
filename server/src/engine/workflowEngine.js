import WorkflowExecution from '../models/WorkflowExecution.js';
import ApprovalTask from '../models/ApprovalTask.js';
import Membership from '../models/Membership.js';
import Request from '../models/Request.js';
import ApiError from '../utils/ApiError.js';
import {
  assertValidExecutionTransition,
  evaluateConditionStep,
  evaluateStageCondition
} from './executionTransitions.js';
import { hydrateWorkflowDefaults } from './workflowDefinitions.js';
import { recordActivity } from '../services/activity.service.js';
import { createNotification } from '../services/notification.service.js';

/**
 * Resolves the authorized approver for a legacy step or configurable approval stage.
 * Strictly prevents self-approval and never silently falls back to arbitrary users.
 */
async function resolveStageApprover({
  organizationId,
  approver,
  requesterId,
  requesterMembership
}) {
  const { type, value } = approver || {};

  if (type === 'reporting_manager' || (type === 'role' && value === 'manager')) {
    if (!requesterMembership?.managerId) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: 'No reporting manager is assigned to the requester for this approval stage.'
      };
    }

    if (String(requesterMembership.managerId) === String(requesterId)) {
      return {
        ok: false,
        code: 'SELF_APPROVAL_BLOCKED',
        message: 'Requester cannot be assigned as their own approver.'
      };
    }

    const managerMembership = await Membership.findOne({
      organizationId,
      userId: requesterMembership.managerId,
      status: 'active',
      role: { $in: ['manager', 'admin', 'owner'] }
    })
      .populate('userId', 'name email isActive')
      .lean();

    if (!managerMembership || !managerMembership.userId?.isActive) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: 'Assigned reporting manager is inactive or not a valid approver in this organization.'
      };
    }

    return {
      ok: true,
      assignmentType: type,
      assigneeId: managerMembership.userId._id,
      assigneeName: managerMembership.userId.name,
      assigneeRole: managerMembership.role
    };
  }

  if (type === 'capability' || (type === 'role' && ['finance', 'procurement'].includes(value))) {
    const cap = value;
    const candidates = await Membership.find({
      organizationId,
      status: 'active',
      capabilities: cap,
      userId: { $ne: requesterId }
    })
      .populate('userId', 'name email isActive')
      .sort({ createdAt: 1 })
      .lean();

    const preferred = candidates.find((c) => c.userId?.isActive);
    if (!preferred) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: `No active member with ${cap} capability is available in this organization.`
      };
    }

    return {
      ok: true,
      assignmentType: 'role',
      assigneeId: preferred.userId._id,
      assigneeName: preferred.userId.name,
      assigneeRole: preferred.role
    };
  }

  if (type === 'role') {
    const candidates = await Membership.find({
      organizationId,
      status: 'active',
      role: value,
      userId: { $ne: requesterId }
    })
      .populate('userId', 'name email isActive')
      .sort({ createdAt: 1 })
      .lean();

    const preferred = candidates.find((c) => c.userId?.isActive);
    if (!preferred) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: `No active ${value.toUpperCase()} reviewer is available in this organization.`
      };
    }

    return {
      ok: true,
      assignmentType: 'role',
      assigneeId: preferred.userId._id,
      assigneeName: preferred.userId.name,
      assigneeRole: preferred.role
    };
  }

  if (type === 'user') {
    if (String(value) === String(requesterId)) {
      return {
        ok: false,
        code: 'SELF_APPROVAL_BLOCKED',
        message: 'Configured approver cannot approve their own request.'
      };
    }

    const userMembership = await Membership.findOne({
      organizationId,
      userId: value,
      status: 'active'
    })
      .populate('userId', 'name email isActive')
      .lean();

    if (!userMembership || !userMembership.userId?.isActive) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: 'Configured specific approver is inactive or no longer belongs to this organization.'
      };
    }

    return {
      ok: true,
      assignmentType: 'user',
      assigneeId: userMembership.userId._id,
      assigneeName: userMembership.userId.name,
      assigneeRole: userMembership.role
    };
  }

  return {
    ok: false,
    code: 'INVALID_STEP_CONFIG',
    message: `Unsupported approver type: ${type}`
  };
}

async function resolveLegacyApprover({ organizationId, step, requesterId, requesterMembership, workflowConfig }) {
  const approverSource = step.config?.approverSource;

  if (approverSource === 'requester_manager') {
    return resolveStageApprover({
      organizationId,
      approver: { type: 'reporting_manager', value: 'manager' },
      requesterId,
      requesterMembership
    });
  }

  if (approverSource === 'hr_role') {
    return resolveStageApprover({
      organizationId,
      approver: { type: 'role', value: 'hr' },
      requesterId,
      requesterMembership
    });
  }

  if (approverSource === 'escalated_role') {
    const allowedRoles = workflowConfig?.escalatedApproverRoles?.length
      ? workflowConfig.escalatedApproverRoles
      : ['owner', 'admin'];

    const candidates = await Membership.find({
      organizationId,
      status: 'active',
      role: { $in: allowedRoles },
      userId: { $ne: requesterId }
    })
      .populate('userId', 'name email isActive')
      .sort({ createdAt: 1 })
      .lean();

    const activeCandidates = candidates.filter((c) => c.userId?.isActive);
    const preferred =
      activeCandidates.find((c) => c.role === 'owner') ||
      activeCandidates.find((c) => c.role === 'admin') ||
      activeCandidates[0];

    if (!preferred) {
      return {
        ok: false,
        code: 'MISSING_APPROVER',
        message: 'No active Owner or Admin is available to handle escalated approval.'
      };
    }

    return {
      ok: true,
      assignmentType: 'role',
      assigneeId: preferred.userId._id,
      assigneeName: preferred.userId.name,
      assigneeRole: preferred.role
    };
  }

  return {
    ok: false,
    code: 'INVALID_STEP_CONFIG',
    message: `Unsupported approver source: ${approverSource}`
  };
}

async function markExecutionFailed({ execution, request, actorId, code, message, stepId }) {
  assertValidExecutionTransition(execution.status, 'failed');

  execution.status = 'failed';
  execution.completedAt = new Date();
  execution.error = {
    code,
    message,
    stepId: stepId || execution.currentStepId || null,
    occurredAt: new Date()
  };
  if (stepId || execution.currentNodeId) {
    execution.failedNodes = [
      ...(execution.failedNodes || []),
      {
        nodeId: stepId || execution.currentNodeId,
        label: execution.currentStepName,
        error: message,
        timestamp: new Date()
      }
    ];
  }
  await execution.save();

  request.status = 'failed';
  request.currentStage = 'failed';
  request.decidedAt = new Date();
  await request.save();

  await recordActivity({
    organizationId: execution.organizationId,
    actorId,
    requestId: request._id,
    executionId: execution._id,
    eventType: 'workflow_failed',
    description: `Workflow failed at step "${execution.currentStepName}": ${message}`,
    metadata: { code, stepId }
  });

  await createNotification({
    organizationId: execution.organizationId,
    recipientId: request.requesterId,
    type: 'workflow_failed',
    title: 'Workflow execution failed',
    message: `Your request "${request.title}" could not proceed: ${message}`,
    relatedRequestId: request._id
  });

  const notificationsCfg = execution.workflowSnapshot?.notifications || {};
  if (notificationsCfg.notifyAdminsOnFailure !== false) {
    const admins = await Membership.find({
      organizationId: execution.organizationId,
      status: 'active',
      role: { $in: ['owner', 'admin'] },
      userId: { $ne: request.requesterId }
    })
      .select('userId')
      .lean();

    await Promise.all(
      admins.map((admin) =>
        createNotification({
          organizationId: execution.organizationId,
          recipientId: admin.userId,
          type: 'workflow_failed',
          title: 'Workflow failure alert',
          message: `Execution failed for "${request.title}" (${message}).`,
          relatedRequestId: request._id
        })
      )
    );
  }

  return execution;
}

async function resolveDefaultOperationalAssignee({
  organizationId,
  membershipId,
  capability,
  excludeUserId
}) {
  if (!membershipId) return null;
  const member = await Membership.findOne({
    _id: membershipId,
    organizationId,
    status: 'active',
    capabilities: capability,
    ...(excludeUserId ? { userId: { $ne: excludeUserId } } : {})
  })
    .populate('userId', 'name email isActive')
    .lean();

  if (!member || !member.userId?.isActive) {
    return null;
  }

  return member;
}

async function completeExecution({ execution, request, actorId }) {
  assertValidExecutionTransition(execution.status, 'completed');
  execution.status = 'completed';
  execution.completedAt = new Date();
  execution.currentStepName = 'Completed';
  await execution.save();

  request.status = 'approved';
  request.currentStage = 'completed';
  request.decidedAt = new Date();

  const snapshotConfig = execution.workflowSnapshot?.config || {};
  let defaultFinanceMember = null;
  let defaultProcurementMember = null;

  if (request.requestType === 'expense') {
    defaultFinanceMember = await resolveDefaultOperationalAssignee({
      organizationId: execution.organizationId,
      membershipId: snapshotConfig.defaultFinanceAssigneeMembershipId,
      capability: 'finance',
      excludeUserId: request.requesterId
    });

    const prev = request.expenseLifecycle || {};
    request.expenseLifecycle = {
      ...prev,
      approvalStatus: 'approved',
      reimbursementStatus: 'pending_payment',
      financeQueueStatus: 'queued',
      assignedFinanceMembershipId: defaultFinanceMember ? defaultFinanceMember._id : null,
      assignedFinanceUserId: defaultFinanceMember ? defaultFinanceMember.userId._id : null,
      reimbursementHistory: [
        ...(prev.reimbursementHistory || []),
        {
          status: 'pending_payment',
          note: defaultFinanceMember
            ? `All approval stages completed; assigned to ${defaultFinanceMember.userId.name} for Finance review and reimbursement.`
            : 'All approval stages completed; queued for Finance review and reimbursement.',
          actorId: actorId || request.requesterId,
          createdAt: new Date()
        }
      ]
    };
  } else if (request.requestType === 'purchase') {
    defaultProcurementMember = await resolveDefaultOperationalAssignee({
      organizationId: execution.organizationId,
      membershipId: snapshotConfig.defaultProcurementAssigneeMembershipId,
      capability: 'procurement',
      excludeUserId: request.requesterId
    });

    const prev = request.purchaseLifecycle || {};
    request.purchaseLifecycle = {
      ...prev,
      approvalStatus: 'approved_for_purchase',
      procurementStatus:
        prev.procurementStatus && prev.procurementStatus !== 'not_started'
          ? prev.procurementStatus
          : 'pending_review',
      assignedProcurementMembershipId: defaultProcurementMember ? defaultProcurementMember._id : null,
      assignedProcurementUserId: defaultProcurementMember ? defaultProcurementMember.userId._id : null
    };
  }

  await request.save();

  await recordActivity({
    organizationId: execution.organizationId,
    actorId,
    requestId: request._id,
    executionId: execution._id,
    eventType: 'workflow_completed',
    description: `Workflow completed and request "${request.title}" was approved.`,
    metadata: { finalStatus: 'approved' }
  });

  if (request.requestType === 'expense') {
    if (defaultFinanceMember) {
      await createNotification({
        organizationId: execution.organizationId,
        recipientId: defaultFinanceMember.userId._id,
        type: 'finance_queue_assigned',
        title: 'Expense assigned for reimbursement',
        message: `Approved expense "${request.title}" has been assigned to you for Finance review and payment.`,
        relatedRequestId: request._id
      });
    } else {
      const financeMembers = await Membership.find({
        organizationId: execution.organizationId,
        status: 'active',
        capabilities: 'finance',
        userId: { $ne: request.requesterId }
      })
        .select('userId')
        .lean();

      await Promise.all(
        financeMembers.map((fm) =>
          createNotification({
            organizationId: execution.organizationId,
            recipientId: fm.userId,
            type: 'finance_queue_assigned',
            title: 'Expense ready for reimbursement',
            message: `Approved expense "${request.title}" is queued for Finance review and payment.`,
            relatedRequestId: request._id
          })
        )
      );
    }
  } else if (request.requestType === 'purchase') {
    if (defaultProcurementMember) {
      await createNotification({
        organizationId: execution.organizationId,
        recipientId: defaultProcurementMember.userId._id,
        type: 'procurement_queue_assigned',
        title: 'Purchase assigned for procurement',
        message: `Approved requisition "${request.title}" has been assigned to you for vendor quotations and PO tracking.`,
        relatedRequestId: request._id
      });
    } else {
      const procurementMembers = await Membership.find({
        organizationId: execution.organizationId,
        status: 'active',
        capabilities: 'procurement',
        userId: { $ne: request.requesterId }
      })
        .select('userId')
        .lean();

      await Promise.all(
        procurementMembers.map((pm) =>
          createNotification({
            organizationId: execution.organizationId,
            recipientId: pm.userId,
            type: 'procurement_queue_assigned',
            title: 'Purchase approved for procurement',
            message: `Approved requisition "${request.title}" is ready for vendor quotations and PO tracking.`,
            relatedRequestId: request._id
          })
        )
      );
    }
  }

  const notificationsCfg = execution.workflowSnapshot?.notifications || {};
  if (notificationsCfg.notifyRequesterOnDecision !== false) {
    await createNotification({
      organizationId: execution.organizationId,
      recipientId: request.requesterId,
      type: 'workflow_completed',
      title: 'Request approved',
      message: `Your request "${request.title}" has been approved and completed.`,
      relatedRequestId: request._id
    });
  }

  return execution;
}

async function pauseForApprovalStage({
  execution,
  request,
  actorId,
  stageId,
  stageName,
  resolution,
  isFollowUpStage = false,
  deadlineHours = null,
  requireComment = false
}) {
  assertValidExecutionTransition(execution.status, 'waiting_for_approval');
  execution.status = 'waiting_for_approval';
  await execution.save();

  request.status = 'in_review';
  request.currentStage = stageId;
  if (request.requestType === 'expense') {
    request.expenseLifecycle = {
      ...(request.expenseLifecycle || {}),
      approvalStatus: 'waiting_for_approval'
    };
  } else if (request.requestType === 'purchase') {
    request.purchaseLifecycle = {
      ...(request.purchaseLifecycle || {}),
      approvalStatus: 'pending_approval'
    };
  }
  await request.save();

  const numericDeadlineHours = Number(deadlineHours);
  const dueAt =
    Number.isFinite(numericDeadlineHours) && numericDeadlineHours > 0
      ? new Date(Date.now() + numericDeadlineHours * 60 * 60 * 1000)
      : null;

  const task = await ApprovalTask.create({
    organizationId: execution.organizationId,
    requestId: request._id,
    executionId: execution._id,
    stepId: stageId,
    stepName: stageName,
    stage: stageId,
    assignmentType: resolution.assignmentType || 'role',
    assigneeId: resolution.assigneeId,
    assigneeRole: resolution.assigneeRole,
    status: 'pending',
    dueAt,
    requireComment: Boolean(requireComment)
  });

  await recordActivity({
    organizationId: execution.organizationId,
    actorId,
    requestId: request._id,
    executionId: execution._id,
    eventType: isFollowUpStage ? 'additional_approval_required' : 'approval_task_assigned',
    description: `Assigned "${stageName}" to ${resolution.assigneeName} (${resolution.assigneeRole}).`,
    metadata: {
      taskId: task._id,
      assigneeId: resolution.assigneeId,
      stage: stageId,
      dueAt,
      requireComment: Boolean(requireComment)
    }
  });

  const notificationsCfg = execution.workflowSnapshot?.notifications || {};
  if (notificationsCfg.notifyApproversOnAssign !== false) {
    await createNotification({
      organizationId: execution.organizationId,
      recipientId: resolution.assigneeId,
      type: 'approval_task_assigned',
      title: 'Approval task assigned',
      message: `${request.title} requires your ${stageName.toLowerCase()}.`,
      relatedRequestId: request._id,
      relatedTaskId: task._id
    });
  }

  if (isFollowUpStage && notificationsCfg.notifyRequesterOnDecision !== false) {
    await createNotification({
      organizationId: execution.organizationId,
      recipientId: request.requesterId,
      type: 'additional_approval_required',
      title: stageId === 'hr_approval' ? 'HR review stage' : 'Additional approval required',
      message: `Your request "${request.title}" advanced to "${stageName}" (${resolution.assigneeName}).`,
      relatedRequestId: request._id,
      relatedTaskId: task._id
    });
  }

  return execution;
}

/**
 * Advances configurable ordered approvalStages starting at startStageIndex.
 */
async function advanceConfiguredStages({
  execution,
  request,
  requesterMembership,
  actorId,
  startStageIndex,
  isFollowUpStage = false
}) {
  const stages = [...(execution.workflowSnapshot.approvalStages || [])].sort(
    (a, b) => (a.order || 0) - (b.order || 0)
  );

  for (let idx = startStageIndex; idx < stages.length; idx += 1) {
    const stage = stages[idx];
    execution.currentStepIndex = idx;
    execution.currentStepId = stage.stageId;
    execution.currentStepName = stage.name;

    let shouldRun = true;
    try {
      shouldRun = evaluateStageCondition(stage.condition, execution.triggerData);
    } catch (err) {
      return markExecutionFailed({
        execution,
        request,
        actorId,
        code: 'CONDITION_ERROR',
        message: err.message,
        stepId: stage.stageId
      });
    }

    if (!shouldRun) {
      continue;
    }

    const resolution = await resolveStageApprover({
      organizationId: execution.organizationId,
      approver: stage.approver,
      requesterId: request.requesterId,
      requesterMembership
    });

    if (!resolution.ok) {
      return markExecutionFailed({
        execution,
        request,
        actorId,
        code: resolution.code,
        message: resolution.message,
        stepId: stage.stageId
      });
    }

    return pauseForApprovalStage({
      execution,
      request,
      actorId,
      stageId: stage.stageId,
      stageName: stage.name,
      resolution,
      isFollowUpStage: isFollowUpStage || idx > 0,
      deadlineHours: stage.deadlineHours,
      requireComment: stage.requireComment
    });
  }

  return completeExecution({ execution, request, actorId });
}

/**
 * Legacy node-based step runner preserved for existing running executions created before stage config.
 */
async function advanceLegacySteps({ execution, request, requesterMembership, actorId, startStepIndex }) {
  const steps = execution.workflowSnapshot.steps || [];
  let index = startStepIndex;
  let guard = 0;

  while (index < steps.length) {
    guard += 1;
    if (guard > 25) {
      return markExecutionFailed({
        execution,
        request,
        actorId,
        code: 'CYCLE_GUARD',
        message: 'Workflow step execution exceeded maximum step limit.',
        stepId: steps[index]?.stepId
      });
    }

    const step = steps[index];
    execution.currentStepIndex = index;
    execution.currentStepId = step.stepId;
    execution.currentStepName = step.name;

    if (step.nodeType === 'trigger' || step.nodeType === 'action') {
      index += 1;
      continue;
    }

    if (step.nodeType === 'condition') {
      let result;
      try {
        result = evaluateConditionStep(step, execution.triggerData, execution.workflowSnapshot.config);
      } catch (err) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'CONDITION_ERROR',
          message: err.message,
          stepId: step.stepId
        });
      }

      const targetStepId = result ? step.config?.trueStepId : step.config?.falseStepId;
      const nextIndex = steps.findIndex((s) => s.stepId === targetStepId);
      if (nextIndex === -1) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'INVALID_TRANSITION',
          message: `Condition target step "${targetStepId}" not found in workflow snapshot.`,
          stepId: step.stepId
        });
      }

      index = nextIndex;
      continue;
    }

    if (step.nodeType === 'approval') {
      const resolution = await resolveLegacyApprover({
        organizationId: execution.organizationId,
        step,
        requesterId: request.requesterId,
        requesterMembership,
        workflowConfig: execution.workflowSnapshot.config
      });

      if (!resolution.ok) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: resolution.code,
          message: resolution.message,
          stepId: step.stepId
        });
      }

      const stageId = step.config?.stage || 'manager_approval';
      return pauseForApprovalStage({
        execution,
        request,
        actorId,
        stageId,
        stageName: step.name,
        resolution,
        isFollowUpStage: stageId === 'escalated_approval' || stageId === 'hr_approval'
      });
    }

    if (step.nodeType === 'completion') {
      return completeExecution({ execution, request, actorId });
    }

    return markExecutionFailed({
      execution,
      request,
      actorId,
      code: 'UNKNOWN_NODE_TYPE',
      message: `Unsupported node type "${step.nodeType}".`,
      stepId: step.stepId
    });
  }

  return markExecutionFailed({
    execution,
    request,
    actorId,
    code: 'UNTERMINATED_WORKFLOW',
    message: 'Workflow ended without reaching a completion step.'
  });
}

async function executeWhitelistedGraphAction({ node, execution, request, actorId }) {
  const { actionType, title, message, targetStatus, targetCapability } = node.config || {};

  if (actionType === 'create_notification') {
    await createNotification({
      organizationId: execution.organizationId,
      recipientId: request.requesterId,
      type: 'additional_approval_required',
      title: title || node.label || 'Workflow notification',
      message: message || `Update on request "${request.title}".`,
      relatedRequestId: request._id
    });
    return;
  }

  if (actionType === 'update_request_status') {
    const allowedStage = ['submitted', 'under_review', 'in_review', 'pending_review'].includes(targetStatus)
      ? targetStatus
      : 'under_review';
    request.currentStage = allowedStage;
    if (request.requestType === 'expense' && request.expenseLifecycle) {
      request.expenseLifecycle.approvalStatus = allowedStage === 'submitted' ? 'submitted' : 'under_review';
    }
    await request.save();
    return;
  }

  if (actionType === 'mark_expense_ready_for_finance' && request.requestType === 'expense') {
    const defaultFinanceMember = await resolveDefaultOperationalAssignee({
      organizationId: execution.organizationId,
      membershipId: execution.workflowSnapshot?.config?.defaultFinanceAssigneeMembershipId,
      capability: 'finance',
      excludeUserId: request.requesterId
    });
    const prev = request.expenseLifecycle || {};
    request.expenseLifecycle = {
      ...prev,
      reimbursementStatus: prev.reimbursementStatus === 'paid' ? 'paid' : 'pending_payment',
      financeQueueStatus: prev.reimbursementStatus === 'paid' ? 'completed' : 'queued',
      assignedFinanceMembershipId: defaultFinanceMember
        ? defaultFinanceMember._id
        : prev.assignedFinanceMembershipId || null,
      assignedFinanceUserId: defaultFinanceMember
        ? defaultFinanceMember.userId._id
        : prev.assignedFinanceUserId || null
    };
    await request.save();
    return;
  }

  if (actionType === 'mark_purchase_ready_for_procurement' && request.requestType === 'purchase') {
    const defaultProcurementMember = await resolveDefaultOperationalAssignee({
      organizationId: execution.organizationId,
      membershipId: execution.workflowSnapshot?.config?.defaultProcurementAssigneeMembershipId,
      capability: 'procurement',
      excludeUserId: request.requesterId
    });
    const prev = request.purchaseLifecycle || {};
    request.purchaseLifecycle = {
      ...prev,
      procurementStatus:
        prev.procurementStatus && prev.procurementStatus !== 'not_started'
          ? prev.procurementStatus
          : 'pending_review',
      assignedProcurementMembershipId: defaultProcurementMember
        ? defaultProcurementMember._id
        : prev.assignedProcurementMembershipId || null,
      assignedProcurementUserId: defaultProcurementMember
        ? defaultProcurementMember.userId._id
        : prev.assignedProcurementUserId || null
    };
    await request.save();
    return;
  }

  if (actionType === 'assign_responsibility') {
    const cap = ['finance', 'procurement'].includes(targetCapability) ? targetCapability : 'finance';
    const configuredMembershipId =
      cap === 'finance'
        ? execution.workflowSnapshot?.config?.defaultFinanceAssigneeMembershipId
        : execution.workflowSnapshot?.config?.defaultProcurementAssigneeMembershipId;
    const defaultMember = await resolveDefaultOperationalAssignee({
      organizationId: execution.organizationId,
      membershipId: configuredMembershipId,
      capability: cap,
      excludeUserId: request.requesterId
    });

    if (defaultMember) {
      await createNotification({
        organizationId: execution.organizationId,
        recipientId: defaultMember.userId._id,
        type: cap === 'finance' ? 'finance_queue_assigned' : 'procurement_queue_assigned',
        title: title || `Assigned to ${cap}`,
        message: message || `Request "${request.title}" has been assigned to you for ${cap} handling.`,
        relatedRequestId: request._id
      });
      return;
    }

    const members = await Membership.find({
      organizationId: execution.organizationId,
      status: 'active',
      capabilities: cap,
      userId: { $ne: request.requesterId }
    })
      .select('userId')
      .lean();

    await Promise.all(
      members.map((m) =>
        createNotification({
          organizationId: execution.organizationId,
          recipientId: m.userId,
          type: cap === 'finance' ? 'finance_queue_assigned' : 'procurement_queue_assigned',
          title: title || `Assigned to ${cap}`,
          message: message || `Request "${request.title}" requires ${cap} attention.`,
          relatedRequestId: request._id
        })
      )
    );
    return;
  }

  await recordActivity({
    organizationId: execution.organizationId,
    actorId,
    requestId: request._id,
    executionId: execution._id,
    eventType: 'workflow_started',
    description: `Executed action node "${node.label}".`
  });
}

function findOutgoingGraphEdge(edges, sourceId, preferredHandle = null) {
  const candidates = edges.filter((e) => e.source === sourceId);
  if (candidates.length === 0) return null;
  if (preferredHandle) {
    const exact = candidates.find(
      (e) =>
        e.sourceHandle === preferredHandle ||
        String(e.label || '').toLowerCase() === String(preferredHandle).toLowerCase()
    );
    if (exact) return exact;
  }
  return (
    candidates.find((e) => !e.sourceHandle || e.sourceHandle === 'default' || e.sourceHandle === 'approved') ||
    candidates[0]
  );
}

async function runGraphFromNode({
  execution,
  request,
  requesterMembership,
  actorId,
  startNodeId,
  isFollowUpStage = false
}) {
  const graph = execution.workflowSnapshot?.graph || { nodes: [], edges: [] };
  const nodes = graph.nodes || [];
  const edges = graph.edges || [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  let currentId = startNodeId;
  let guard = 0;

  while (currentId) {
    guard += 1;
    if (guard > nodes.length + 10) {
      return markExecutionFailed({
        execution,
        request,
        actorId,
        code: 'CYCLE_GUARD',
        message: 'Graph execution exceeded maximum traversal steps.',
        stepId: currentId
      });
    }

    const node = nodeMap.get(currentId);
    if (!node) {
      return markExecutionFailed({
        execution,
        request,
        actorId,
        code: 'MISSING_NODE',
        message: `Workflow node "${currentId}" could not be found in snapshot.`,
        stepId: currentId
      });
    }

    execution.currentNodeId = node.id;
    execution.currentStepId = node.id;
    execution.currentStepName = node.label || node.type;

    if (node.type === 'trigger') {
      execution.completedNodes = [
        ...(execution.completedNodes || []),
        {
          nodeId: node.id,
          nodeType: 'trigger',
          label: node.label,
          status: 'completed',
          timestamp: new Date()
        }
      ];
      const nextEdge = findOutgoingGraphEdge(edges, node.id);
      if (!nextEdge) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'UNTERMINATED_WORKFLOW',
          message: 'Trigger node has no outgoing edge.',
          stepId: node.id
        });
      }
      currentId = nextEdge.target;
      continue;
    }

    if (node.type === 'condition') {
      let branchResult = false;
      try {
        branchResult = evaluateStageCondition(
          { enabled: true, ...(node.config || {}) },
          execution.triggerData
        );
      } catch (err) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'CONDITION_ERROR',
          message: err.message,
          stepId: node.id
        });
      }

      const branchKey = branchResult ? 'true' : 'false';
      execution.selectedBranches = [
        ...(execution.selectedBranches || []),
        {
          conditionNodeId: node.id,
          label: node.label,
          branch: branchKey,
          field: node.config?.field,
          evaluatedValue: execution.triggerData?.[node.config?.field] ?? null,
          timestamp: new Date()
        }
      ];
      execution.completedNodes = [
        ...(execution.completedNodes || []),
        {
          nodeId: node.id,
          nodeType: 'condition',
          label: node.label,
          status: 'completed',
          outcome: branchKey,
          timestamp: new Date()
        }
      ];

      const nextEdge = findOutgoingGraphEdge(edges, node.id, branchKey);
      if (!nextEdge) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'INVALID_BRANCH',
          message: `Condition node "${node.label}" lacks a "${branchKey}" branch.`,
          stepId: node.id
        });
      }
      currentId = nextEdge.target;
      continue;
    }

    if (node.type === 'action') {
      try {
        await executeWhitelistedGraphAction({ node, execution, request, actorId });
      } catch (err) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'ACTION_FAILED',
          message: err.message,
          stepId: node.id
        });
      }

      execution.completedNodes = [
        ...(execution.completedNodes || []),
        {
          nodeId: node.id,
          nodeType: 'action',
          label: node.label,
          status: 'completed',
          outcome: node.config?.actionType,
          timestamp: new Date()
        }
      ];
      const nextEdge = findOutgoingGraphEdge(edges, node.id);
      if (!nextEdge) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: 'UNTERMINATED_WORKFLOW',
          message: `Action node "${node.label}" has no outgoing connection.`,
          stepId: node.id
        });
      }
      currentId = nextEdge.target;
      continue;
    }

    if (node.type === 'approval') {
      const resolution = await resolveStageApprover({
        organizationId: execution.organizationId,
        approver: node.config?.approver,
        requesterId: request.requesterId,
        requesterMembership
      });

      if (!resolution.ok) {
        return markExecutionFailed({
          execution,
          request,
          actorId,
          code: resolution.code,
          message: resolution.message,
          stepId: node.id
        });
      }

      return pauseForApprovalStage({
        execution,
        request,
        actorId,
        stageId: node.id,
        stageName: node.label || node.config?.stageName || 'Approval',
        resolution,
        isFollowUpStage,
        deadlineHours: node.config?.deadlineHours,
        requireComment: Boolean(node.config?.requireComment)
      });
    }

    if (node.type === 'end') {
      const outcome = node.config?.outcome || 'approved';
      execution.completedNodes = [
        ...(execution.completedNodes || []),
        {
          nodeId: node.id,
          nodeType: 'end',
          label: node.label,
          status: 'completed',
          outcome,
          timestamp: new Date()
        }
      ];

      if (outcome === 'approved') {
        return completeExecution({ execution, request, actorId });
      }

      // Rejected or Cancelled End Node
      const finalExecStatus = 'rejected';
      assertValidExecutionTransition(execution.status, finalExecStatus);
      execution.status = finalExecStatus;
      execution.completedAt = new Date();
      execution.currentStepName = node.label || 'Rejected';
      await execution.save();

      request.status = outcome === 'cancelled' ? 'cancelled' : 'rejected';
      request.currentStage = outcome === 'cancelled' ? 'cancelled' : 'rejected';
      request.decidedAt = new Date();
      if (request.requestType === 'expense') {
        request.expenseLifecycle = {
          ...(request.expenseLifecycle || {}),
          approvalStatus: 'rejected',
          reimbursementStatus: 'not_eligible',
          financeQueueStatus: 'none'
        };
      } else if (request.requestType === 'purchase') {
        request.purchaseLifecycle = {
          ...(request.purchaseLifecycle || {}),
          approvalStatus: outcome === 'cancelled' ? 'cancelled' : 'rejected',
          procurementStatus: 'cancelled'
        };
      }
      await request.save();

      return execution;
    }

    return markExecutionFailed({
      execution,
      request,
      actorId,
      code: 'UNKNOWN_NODE_TYPE',
      message: `Unsupported graph node type "${node.type}".`,
      stepId: node.id
    });
  }

  return markExecutionFailed({
    execution,
    request,
    actorId,
    code: 'UNTERMINATED_WORKFLOW',
    message: 'Workflow graph execution ended without reaching an End node.'
  });
}

/**
 * Starts a persisted workflow execution for a newly created request.
 */
export async function startExecution({ organizationId, workflow, request, requesterMembership }) {
  if (!workflow.isActive) {
    throw new ApiError(400, `The ${workflow.name} workflow is currently inactive`);
  }

  const hydrated = hydrateWorkflowDefaults(workflow);

  const snapshot = {
    name: hydrated.name,
    workflowType: hydrated.workflowType,
    version: hydrated.version,
    executionMode: hydrated.executionMode || 'linear',
    config: JSON.parse(JSON.stringify(hydrated.config || {})),
    approvalStages: JSON.parse(JSON.stringify(hydrated.approvalStages || [])),
    graph: JSON.parse(JSON.stringify(hydrated.graph || { nodes: [], edges: [] })),
    notifications: JSON.parse(JSON.stringify(hydrated.notifications || {})),
    steps: JSON.parse(JSON.stringify(hydrated.steps || []))
  };

  const triggerGraphNode =
    snapshot.executionMode === 'graph'
      ? (snapshot.graph?.nodes || []).find((n) => n.type === 'trigger')
      : null;

  const execution = await WorkflowExecution.create({
    organizationId,
    workflowId: workflow._id,
    workflowSnapshot: snapshot,
    requestId: request._id,
    requesterId: request.requesterId,
    triggerData: request.payload,
    currentStepIndex: 0,
    currentStepId: triggerGraphNode?.id || snapshot.approvalStages[0]?.stageId || snapshot.steps[0]?.stepId || '',
    currentStepName: triggerGraphNode?.label || snapshot.approvalStages[0]?.name || snapshot.steps[0]?.name || 'Start',
    currentNodeId: triggerGraphNode?.id || '',
    status: 'running',
    startedAt: new Date()
  });

  request.executionId = execution._id;
  await request.save();

  await recordActivity({
    organizationId,
    actorId: request.requesterId,
    requestId: request._id,
    executionId: execution._id,
    eventType: 'workflow_started',
    description: `Started ${hydrated.name} (v${hydrated.version}) execution.`,
    metadata: { workflowVersion: hydrated.version, executionMode: snapshot.executionMode }
  });

  if (snapshot.notifications?.notifySubmitterOnSubmit !== false) {
    await createNotification({
      organizationId,
      recipientId: request.requesterId,
      type: 'request_submitted',
      title: 'Request submitted',
      message: `Your request "${request.title}" has been submitted for approval.`,
      relatedRequestId: request._id
    });
  }

  if (snapshot.executionMode === 'graph' && snapshot.graph?.nodes?.length > 0 && triggerGraphNode) {
    return runGraphFromNode({
      execution,
      request,
      requesterMembership,
      actorId: request.requesterId,
      startNodeId: triggerGraphNode.id
    });
  }

  if (snapshot.approvalStages.length > 0) {
    return advanceConfiguredStages({
      execution,
      request,
      requesterMembership,
      actorId: request.requesterId,
      startStageIndex: 0
    });
  }

  return advanceLegacySteps({
    execution,
    request,
    requesterMembership,
    actorId: request.requesterId,
    startStepIndex: 0
  });
}

/**
 * Resumes a persisted workflow execution after an authorized approver submits a decision.
 */
export async function resumeExecution({ organizationId, executionId, task, decision, actor, comment }) {
  const execution = await WorkflowExecution.findOne({ _id: executionId, organizationId });
  if (!execution) {
    throw new ApiError(404, 'Workflow execution record not found');
  }

  if (execution.status !== 'waiting_for_approval') {
    throw new ApiError(
      409,
      `Workflow execution cannot be resumed because its status is "${execution.status}"`
    );
  }

  const request = await Request.findOne({ _id: execution.requestId, organizationId });
  if (!request) {
    throw new ApiError(404, 'Associated request record not found');
  }

  const notificationsCfg = execution.workflowSnapshot?.notifications || {};
  const isGraphExecution =
    execution.workflowSnapshot?.executionMode === 'graph' &&
    execution.workflowSnapshot?.graph?.nodes?.length > 0;

  execution.approvalDecisions = [
    ...(execution.approvalDecisions || []),
    {
      nodeId: task.stepId,
      stageName: task.stepName,
      taskId: task._id,
      decision,
      actorId: actor._id,
      actorName: actor.name,
      comment,
      decidedAt: new Date()
    }
  ];
  execution.completedNodes = [
    ...(execution.completedNodes || []),
    {
      nodeId: task.stepId,
      nodeType: 'approval',
      label: task.stepName,
      status: decision === 'approved' ? 'completed' : 'rejected',
      outcome: decision,
      actorName: actor.name,
      note: comment,
      timestamp: new Date()
    }
  ];

  if (decision === 'rejected') {
    await recordActivity({
      organizationId,
      actorId: actor._id,
      requestId: request._id,
      executionId: execution._id,
      eventType: 'request_rejected',
      description: `${actor.name} rejected "${task.stepName}"${comment ? `: ${comment}` : '.'}`,
      metadata: {
        taskId: task._id,
        stage: task.stage,
        comment
      }
    });

    if (notificationsCfg.notifyRequesterOnDecision !== false) {
      await createNotification({
        organizationId,
        recipientId: request.requesterId,
        type: 'request_rejected',
        title: 'Request rejected',
        message: `Your request "${request.title}" was rejected by ${actor.name}${comment ? `: ${comment}` : '.'}`,
        relatedRequestId: request._id,
        relatedTaskId: task._id
      });
    }

    if (isGraphExecution) {
      const edges = execution.workflowSnapshot.graph.edges || [];
      const rejectedEdge = edges.find(
        (e) =>
          e.source === task.stepId &&
          (e.sourceHandle === 'rejected' || String(e.label || '').toLowerCase() === 'rejected')
      );
      if (rejectedEdge) {
        const requesterMembership = await Membership.findOne({
          organizationId,
          userId: request.requesterId,
          status: 'active'
        }).lean();
        return runGraphFromNode({
          execution,
          request,
          requesterMembership,
          actorId: actor._id,
          startNodeId: rejectedEdge.target,
          isFollowUpStage: true
        });
      }
    }

    assertValidExecutionTransition(execution.status, 'rejected');
    execution.status = 'rejected';
    execution.completedAt = new Date();
    await execution.save();

    request.status = 'rejected';
    request.currentStage = 'rejected';
    request.decidedAt = new Date();
    if (request.requestType === 'expense') {
      request.expenseLifecycle = {
        ...(request.expenseLifecycle || {}),
        approvalStatus: 'rejected',
        reimbursementStatus: 'not_eligible',
        financeQueueStatus: 'none'
      };
    } else if (request.requestType === 'purchase') {
      request.purchaseLifecycle = {
        ...(request.purchaseLifecycle || {}),
        approvalStatus: 'rejected',
        procurementStatus: 'cancelled'
      };
    }
    await request.save();

    return execution;
  }

  await recordActivity({
    organizationId,
    actorId: actor._id,
    requestId: request._id,
    executionId: execution._id,
    eventType: 'request_approved',
    description: `${actor.name} approved "${task.stepName}"${comment ? `: ${comment}` : '.'}`,
    metadata: {
      taskId: task._id,
      stage: task.stage,
      comment
    }
  });

  if (notificationsCfg.notifyRequesterOnDecision !== false) {
    await createNotification({
      organizationId,
      recipientId: request.requesterId,
      type: 'request_approved',
      title: 'Approval step completed',
      message: `${actor.name} approved "${task.stepName}" for your request "${request.title}".`,
      relatedRequestId: request._id,
      relatedTaskId: task._id
    });
  }

  const requesterMembership = await Membership.findOne({
    organizationId,
    userId: request.requesterId,
    status: 'active'
  }).lean();

  if (isGraphExecution) {
    const edges = execution.workflowSnapshot.graph.edges || [];
    const approvedEdge = findOutgoingGraphEdge(edges, task.stepId, 'approved');
    if (!approvedEdge) {
      return markExecutionFailed({
        execution,
        request,
        actorId: actor._id,
        code: 'INVALID_TRANSITION',
        message: `Approval node "${task.stepName}" has no outgoing approved branch.`,
        stepId: task.stepId
      });
    }
    return runGraphFromNode({
      execution,
      request,
      requesterMembership,
      actorId: actor._id,
      startNodeId: approvedEdge.target,
      isFollowUpStage: true
    });
  }

  const configuredStages = execution.workflowSnapshot?.approvalStages || [];
  if (configuredStages.length > 0) {
    const ordered = [...configuredStages].sort((a, b) => (a.order || 0) - (b.order || 0));
    const currentIdx = ordered.findIndex((s) => s.stageId === task.stepId);
    const nextIdx = currentIdx !== -1 ? currentIdx + 1 : execution.currentStepIndex + 1;

    return advanceConfiguredStages({
      execution,
      request,
      requesterMembership,
      actorId: actor._id,
      startStageIndex: nextIdx,
      isFollowUpStage: true
    });
  }

  const steps = execution.workflowSnapshot.steps || [];
  const taskStepIndex = steps.findIndex((s) => s.stepId === task.stepId);
  const nextStepIndex = taskStepIndex !== -1 ? taskStepIndex + 1 : execution.currentStepIndex + 1;

  return advanceLegacySteps({
    execution,
    request,
    requesterMembership,
    actorId: actor._id,
    startStepIndex: nextStepIndex
  });
}
