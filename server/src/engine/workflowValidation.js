import mongoose from 'mongoose';
import Membership from '../models/Membership.js';
import ApiError from '../utils/ApiError.js';
import { DEFAULT_NOTIFICATION_SETTINGS } from './workflowDefinitions.js';

const SUPPORTED_FIELDS_BY_TYPE = {
  leave: new Set(['leaveType', 'totalDays']),
  expense: new Set(['amount', 'expenseCategory']),
  purchase: new Set(['estimatedCost', 'category'])
};

const NUMERIC_FIELDS = new Set(['amount', 'estimatedCost', 'totalDays']);
const NUMERIC_OPERATORS = new Set(['gt', 'gte', 'lt', 'lte', 'eq', 'neq']);
const STRING_OPERATORS = new Set(['eq', 'neq']);
const APPROVER_ROLES = new Set(['manager', 'hr', 'admin', 'owner']);
const APPROVER_CAPABILITIES = new Set(['finance', 'procurement']);

function sanitizeSlugKey(nameOrKey) {
  return String(nameOrKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/(^_|_$)/g, '');
}

function validateCategoryList(items, label) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, `At least one ${label} entry must be configured`);
  }

  const seenKeys = new Set();
  const normalized = items.map((item) => {
    const name = String(item.name || '').trim();
    if (name.length < 2) {
      throw new ApiError(400, `Each ${label} name must be at least 2 characters`);
    }
    const key = sanitizeSlugKey(item.key || name);
    if (!key) {
      throw new ApiError(400, `Invalid key for ${label} "${name}"`);
    }
    if (seenKeys.has(key)) {
      throw new ApiError(400, `Duplicate ${label} key "${key}" is not allowed`);
    }
    seenKeys.add(key);

    const out = {
      key,
      name,
      description: String(item.description || '').trim().slice(0, 300),
      enabled: item.enabled !== false
    };

    if (item.requiresDocument !== undefined || item.documentRequiredAfterDays !== undefined) {
      out.requiresDocument = Boolean(item.requiresDocument);
      const afterDays =
        item.documentRequiredAfterDays === null ||
        item.documentRequiredAfterDays === '' ||
        item.documentRequiredAfterDays === undefined
          ? null
          : Number(item.documentRequiredAfterDays);
      if (afterDays !== null && (Number.isNaN(afterDays) || afterDays < 0 || afterDays > 365)) {
        throw new ApiError(400, `Invalid document threshold days for "${name}"`);
      }
      out.documentRequiredAfterDays = afterDays;
    }

    return out;
  });

  if (!normalized.some((i) => i.enabled)) {
    throw new ApiError(400, `At least one ${label} must be enabled`);
  }

  return normalized;
}

/**
 * Validates all policy rules, categories, approval stages, approver assignments,
 * and conditions before saving a draft or publishing a workflow version.
 */
export async function validateWorkflowConfiguration({
  organizationId,
  workflowType,
  name,
  description = '',
  isActive = true,
  config = {},
  approvalStages = [],
  notifications = {},
  skipStageValidation = false
}) {
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) {
    throw new ApiError(400, 'Workflow name must be at least 2 characters');
  }

  const normalizedConfig = { ...config };

  if (workflowType === 'leave') {
    normalizedConfig.leaveTypes = validateCategoryList(
      config.leaveTypes || [],
      'leave type'
    );
    normalizedConfig.allowedLeaveTypes = normalizedConfig.leaveTypes
      .filter((lt) => lt.enabled)
      .map((lt) => lt.key);

    const minNotice = Number(config.minimumNoticeDays ?? 0);
    const maxDays = Number(config.maxLeaveDays ?? 30);
    const maxSizeMb = Number(config.maxAttachmentSizeMb ?? 5);

    if (Number.isNaN(minNotice) || minNotice < 0 || minNotice > 90) {
      throw new ApiError(400, 'Minimum advance notice must be between 0 and 90 days');
    }
    if (Number.isNaN(maxDays) || maxDays < 1 || maxDays > 365) {
      throw new ApiError(400, 'Maximum consecutive leave duration must be between 1 and 365 days');
    }
    if (Number.isNaN(maxSizeMb) || maxSizeMb < 1 || maxSizeMb > 5) {
      throw new ApiError(400, 'Maximum attachment size must be between 1 and 5 MB');
    }

    const docMode = config.documentRequirementMode || 'optional';
    if (!['optional', 'mandatory', 'conditional'].includes(docMode)) {
      throw new ApiError(400, 'Invalid document requirement mode');
    }

    normalizedConfig.minimumNoticeDays = Math.floor(minNotice);
    normalizedConfig.maxLeaveDays = Math.floor(maxDays);
    normalizedConfig.allowPastDates = Boolean(config.allowPastDates);
    normalizedConfig.documentRequirementMode = docMode;
    normalizedConfig.maxAttachmentSizeMb = maxSizeMb;
    normalizedConfig.approvalMode = config.approvalMode || 'custom';
    normalizedConfig.formConfig = {
      requireComments: Boolean(config.formConfig?.requireComments),
      allowComments: config.formConfig?.allowComments !== false
    };
  } else if (workflowType === 'expense') {
    normalizedConfig.expenseCategories = validateCategoryList(
      config.expenseCategories || [],
      'expense category'
    );

    const minAmt = Number(config.minAmount ?? 1);
    const maxAmt = Number(config.maxAmount ?? 10000000);
    const receiptAbove = Number(config.receiptRequiredAboveAmount ?? 0);
    const threshold = Number(config.escalationThreshold ?? 10000);
    const maxSizeMb = Number(config.maxAttachmentSizeMb ?? 5);

    if (Number.isNaN(minAmt) || minAmt <= 0) {
      throw new ApiError(400, 'Minimum expense amount must be greater than zero');
    }
    if (Number.isNaN(maxAmt) || maxAmt < minAmt) {
      throw new ApiError(400, 'Maximum expense amount cannot be less than minimum amount');
    }
    if (Number.isNaN(receiptAbove) || receiptAbove < 0) {
      throw new ApiError(400, 'Receipt required threshold cannot be negative');
    }
    if (Number.isNaN(threshold) || threshold < 0) {
      throw new ApiError(400, 'Escalation threshold cannot be negative');
    }
    if (Number.isNaN(maxSizeMb) || maxSizeMb < 1 || maxSizeMb > 5) {
      throw new ApiError(400, 'Maximum receipt size must be between 1 and 5 MB');
    }

    const receiptReq = config.receiptRequirement || 'optional';
    if (!['optional', 'mandatory', 'above_threshold'].includes(receiptReq)) {
      throw new ApiError(400, 'Invalid receipt requirement mode');
    }

    normalizedConfig.minAmount = minAmt;
    normalizedConfig.maxAmount = maxAmt;
    normalizedConfig.receiptRequirement = receiptReq;
    normalizedConfig.receiptRequiredAboveAmount = receiptAbove;
    normalizedConfig.escalationThreshold = threshold;
    normalizedConfig.maxAttachmentSizeMb = maxSizeMb;
    normalizedConfig.allowHrApprover = Boolean(config.allowHrApprover);
    normalizedConfig.formConfig = {
      requireDescription: config.formConfig?.requireDescription !== false
    };

    const rawDefaultFinanceId = config.defaultFinanceAssigneeMembershipId
      ? String(config.defaultFinanceAssigneeMembershipId).trim()
      : '';
    if (rawDefaultFinanceId) {
      if (!mongoose.Types.ObjectId.isValid(rawDefaultFinanceId)) {
        throw new ApiError(400, 'Default Finance processor selection is invalid');
      }
      const financeMember = await Membership.findOne({
        _id: rawDefaultFinanceId,
        organizationId,
        status: 'active',
        capabilities: 'finance'
      })
        .populate('userId', 'isActive')
        .lean();
      if (!financeMember || !financeMember.userId?.isActive) {
        throw new ApiError(
          400,
          'Default Finance processor must be an active member of this organization with Finance capability'
        );
      }
      normalizedConfig.defaultFinanceAssigneeMembershipId = rawDefaultFinanceId;
    } else {
      normalizedConfig.defaultFinanceAssigneeMembershipId = null;
    }
  } else if (workflowType === 'purchase') {
    normalizedConfig.purchaseCategories = validateCategoryList(
      config.purchaseCategories || [],
      'purchase category'
    );

    const maxAmt = Number(config.maxPurchaseAmount ?? 50000000);
    const quoteAbove = Number(config.quotationRequiredAboveAmount ?? 10000);
    const threshold = Number(config.escalationThreshold ?? 10000);
    const maxSizeMb = Number(config.maxAttachmentSizeMb ?? 5);

    if (Number.isNaN(maxAmt) || maxAmt <= 0) {
      throw new ApiError(400, 'Maximum purchase amount must be greater than zero');
    }
    if (Number.isNaN(quoteAbove) || quoteAbove < 0) {
      throw new ApiError(400, 'Quotation threshold cannot be negative');
    }
    if (Number.isNaN(threshold) || threshold < 0) {
      throw new ApiError(400, 'Purchase approval threshold cannot be negative');
    }
    if (Number.isNaN(maxSizeMb) || maxSizeMb < 1 || maxSizeMb > 5) {
      throw new ApiError(400, 'Maximum document size must be between 1 and 5 MB');
    }

    const quoteReq = config.quotationRequirement || 'optional';
    if (!['optional', 'mandatory', 'above_threshold'].includes(quoteReq)) {
      throw new ApiError(400, 'Invalid quotation requirement mode');
    }

    normalizedConfig.maxPurchaseAmount = maxAmt;
    normalizedConfig.quotationRequirement = quoteReq;
    normalizedConfig.quotationRequiredAboveAmount = quoteAbove;
    normalizedConfig.supportingDocRequired = Boolean(config.supportingDocRequired);
    normalizedConfig.escalationThreshold = threshold;
    normalizedConfig.maxAttachmentSizeMb = maxSizeMb;
    normalizedConfig.allowHrApprover = Boolean(config.allowHrApprover);
    normalizedConfig.formConfig = {
      requireBusinessJustification: config.formConfig?.requireBusinessJustification !== false
    };

    const rawDefaultProcurementId = config.defaultProcurementAssigneeMembershipId
      ? String(config.defaultProcurementAssigneeMembershipId).trim()
      : '';
    if (rawDefaultProcurementId) {
      if (!mongoose.Types.ObjectId.isValid(rawDefaultProcurementId)) {
        throw new ApiError(400, 'Default Procurement owner selection is invalid');
      }
      const procMember = await Membership.findOne({
        _id: rawDefaultProcurementId,
        organizationId,
        status: 'active',
        capabilities: 'procurement'
      })
        .populate('userId', 'isActive')
        .lean();
      if (!procMember || !procMember.userId?.isActive) {
        throw new ApiError(
          400,
          'Default Procurement owner must be an active member of this organization with Procurement capability'
        );
      }
      normalizedConfig.defaultProcurementAssigneeMembershipId = rawDefaultProcurementId;
    } else {
      normalizedConfig.defaultProcurementAssigneeMembershipId = null;
    }
  }

  const normalizedStages = [];
  if (!skipStageValidation) {
    // Validate approval stages
    if (!Array.isArray(approvalStages) || approvalStages.length === 0) {
      throw new ApiError(400, 'At least one approval stage is required before publishing');
    }

    const allowedFields = SUPPORTED_FIELDS_BY_TYPE[workflowType] || new Set();
    const seenStageIds = new Set();

    for (let idx = 0; idx < approvalStages.length; idx += 1) {
    const rawStage = approvalStages[idx];
    const stageName = String(rawStage?.name || '').trim();
    if (stageName.length < 2) {
      throw new ApiError(400, `Approval stage #${idx + 1} must have a descriptive name`);
    }

    const stageId = sanitizeSlugKey(rawStage.stageId || `${stageName}_${idx + 1}`) || `stage_${idx + 1}`;
    if (seenStageIds.has(stageId)) {
      throw new ApiError(400, `Duplicate approval stage ID "${stageId}"`);
    }
    seenStageIds.add(stageId);

    const approverType = rawStage?.approver?.type;
    const approverValue = String(rawStage?.approver?.value || '').trim();

    if (!['reporting_manager', 'role', 'capability', 'user'].includes(approverType)) {
      throw new ApiError(400, `Stage "${stageName}" has an unsupported approver type`);
    }

    if (approverType === 'capability') {
      if (!APPROVER_CAPABILITIES.has(approverValue)) {
        throw new ApiError(
          400,
          `Stage "${stageName}" references an unsupported capability "${approverValue}"`
        );
      }
    }

    if (approverType === 'role') {
      if (!APPROVER_ROLES.has(approverValue) && !APPROVER_CAPABILITIES.has(approverValue)) {
        throw new ApiError(400, `Stage "${stageName}" references an invalid role "${approverValue}"`);
      }
      if (
        (workflowType === 'expense' || workflowType === 'purchase') &&
        approverValue === 'hr' &&
        !normalizedConfig.allowHrApprover
      ) {
        throw new ApiError(
          400,
          `HR role cannot be assigned to ${workflowType} approval stage "${stageName}" unless explicitly permitted`
        );
      }
    }

    if (approverType === 'user') {
      if (!mongoose.Types.ObjectId.isValid(approverValue)) {
        throw new ApiError(400, `Stage "${stageName}" has an invalid selected user`);
      }
      const member = await Membership.findOne({
        organizationId,
        userId: approverValue,
        status: 'active'
      })
        .populate('userId', 'isActive')
        .lean();

      if (!member || !member.userId?.isActive) {
        throw new ApiError(
          400,
          `Selected approver in stage "${stageName}" is not an active member of this organization`
        );
      }
      const hasOperationalCapability =
        Array.isArray(member.capabilities) &&
        member.capabilities.some((cap) => ['finance', 'procurement'].includes(cap));
      if (!APPROVER_ROLES.has(member.role) && !hasOperationalCapability) {
        throw new ApiError(
          400,
          `Selected member in stage "${stageName}" must have an approver role or operational capability`
        );
      }
      if (
        (workflowType === 'expense' || workflowType === 'purchase') &&
        member.role === 'hr' &&
        !normalizedConfig.allowHrApprover
      ) {
        throw new ApiError(
          400,
          `HR member cannot be assigned to ${workflowType} stage "${stageName}" unless explicitly permitted`
        );
      }
    }

    const rawCond = rawStage.condition || {};
    const condEnabled = Boolean(rawCond.enabled);
    let normalizedCond = { enabled: false, field: '', operator: 'gt', value: null };

    if (condEnabled) {
      const field = String(rawCond.field || '').trim();
      const operator = String(rawCond.operator || '').trim();
      if (!allowedFields.has(field)) {
        throw new ApiError(400, `Unsupported condition field "${field}" on stage "${stageName}"`);
      }

      if (NUMERIC_FIELDS.has(field)) {
        if (!NUMERIC_OPERATORS.has(operator)) {
          throw new ApiError(400, `Unsupported numeric operator "${operator}" on stage "${stageName}"`);
        }
        const numVal = Number(rawCond.value);
        if (Number.isNaN(numVal) || numVal < 0) {
          throw new ApiError(400, `Condition threshold on stage "${stageName}" must be a non-negative number`);
        }
        if (workflowType === 'expense' && field === 'amount' && numVal > normalizedConfig.maxAmount) {
          throw new ApiError(
            400,
            `Condition threshold on stage "${stageName}" exceeds maximum expense amount (${normalizedConfig.maxAmount})`
          );
        }
        if (
          workflowType === 'purchase' &&
          field === 'estimatedCost' &&
          numVal > normalizedConfig.maxPurchaseAmount
        ) {
          throw new ApiError(
            400,
            `Condition threshold on stage "${stageName}" exceeds maximum purchase amount (${normalizedConfig.maxPurchaseAmount})`
          );
        }
        normalizedCond = { enabled: true, field, operator, value: numVal };
      } else {
        if (!STRING_OPERATORS.has(operator)) {
          throw new ApiError(400, `Unsupported text operator "${operator}" on stage "${stageName}"`);
        }
        const strVal = String(rawCond.value || '').trim();
        if (!strVal) {
          throw new ApiError(400, `Condition value is required on stage "${stageName}"`);
        }
        normalizedCond = { enabled: true, field, operator, value: strVal };
      }
    }

    const rawDeadline = rawStage.deadlineHours;
    const deadlineHours =
      rawDeadline !== undefined && rawDeadline !== null && rawDeadline !== ''
        ? Number(rawDeadline)
        : null;
    if (deadlineHours !== null && (Number.isNaN(deadlineHours) || deadlineHours < 0 || deadlineHours > 720)) {
      throw new ApiError(400, `Deadline hours on stage "${stageName}" must be between 0 and 720`);
    }

    normalizedStages.push({
      stageId,
      name: stageName,
      order: idx + 1,
      approver: {
        type: approverType,
        value: approverType === 'reporting_manager' ? 'manager' : approverValue
      },
      condition: normalizedCond,
      deadlineHours: deadlineHours && deadlineHours > 0 ? deadlineHours : null,
      requireComment: Boolean(rawStage.requireComment),
      required: rawStage.required !== false
    });
    }

    // Ensure at least one unconditional approval path exists so requests cannot silently auto-approve with zero reviewers
    const hasUnconditionalStage = normalizedStages.some((s) => !s.condition.enabled);
    if (!hasUnconditionalStage) {
      throw new ApiError(
        400,
        'Workflow must include at least one unconditional approval stage to guarantee a valid approval path'
      );
    }
  }

  const normalizedNotifications = {
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...(notifications || {})
  };

  return {
    name: cleanName,
    description: String(description || '').trim().slice(0, 500),
    isActive: Boolean(isActive),
    config: normalizedConfig,
    approvalStages: normalizedStages,
    notifications: normalizedNotifications
  };
}
