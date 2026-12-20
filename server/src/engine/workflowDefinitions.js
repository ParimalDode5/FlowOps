import Workflow from '../models/Workflow.js';

export const DEFAULT_LEAVE_TYPES = [
  {
    key: 'annual',
    name: 'Annual Leave',
    description: 'Planned paid vacation or personal time off.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: null
  },
  {
    key: 'sick',
    name: 'Sick Leave',
    description: 'Medical leave for illness or recovery.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: 2
  },
  {
    key: 'casual',
    name: 'Casual Leave',
    description: 'Short-notice personal or urgent errands.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: null
  },
  {
    key: 'parental',
    name: 'Parental Leave',
    description: 'Maternity, paternity, or adoption leave.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: null
  },
  {
    key: 'unpaid',
    name: 'Unpaid Leave',
    description: 'Extended leave without pay.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: null
  },
  {
    key: 'emergency',
    name: 'Emergency Leave',
    description: 'Unforeseen family or personal emergencies.',
    enabled: true,
    requiresDocument: false,
    documentRequiredAfterDays: null
  }
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  { key: 'travel', name: 'Travel', description: 'Flights, rail, cab, and transit.', enabled: true },
  { key: 'meals', name: 'Food', description: 'Client meals and team lunches.', enabled: true },
  { key: 'accommodation', name: 'Accommodation', description: 'Hotel and lodging during work travel.', enabled: true },
  { key: 'software', name: 'Software', description: 'SaaS subscriptions and tools.', enabled: true },
  { key: 'internet', name: 'Internet', description: 'Mobile data and broadband reimbursements.', enabled: true },
  { key: 'equipment', name: 'Equipment', description: 'Peripherals and workspace accessories.', enabled: true },
  { key: 'office_supplies', name: 'Office Supplies', description: 'Stationery and workplace supplies.', enabled: true },
  { key: 'other', name: 'Other', description: 'Miscellaneous approved business expenses.', enabled: true }
];

export const DEFAULT_PURCHASE_CATEGORIES = [
  { key: 'hardware', name: 'Hardware', description: 'Laptops, monitors, and IT hardware.', enabled: true },
  { key: 'software', name: 'Software', description: 'Enterprise licenses and cloud tools.', enabled: true },
  { key: 'furniture', name: 'Furniture', description: 'Desks, chairs, and office fixtures.', enabled: true },
  { key: 'services', name: 'Services', description: 'Consulting, design, and vendor services.', enabled: true },
  { key: 'other', name: 'Other', description: 'General procurement items.', enabled: true }
];

export const DEFAULT_NOTIFICATION_SETTINGS = {
  notifySubmitterOnSubmit: true,
  notifyApproversOnAssign: true,
  notifyRequesterOnDecision: true,
  notifyAdminsOnFailure: true
};

export const LEAVE_WORKFLOW_STEPS = [
  {
    stepId: 'trigger_leave_submitted',
    name: 'Leave Request Submitted',
    nodeType: 'trigger',
    config: { event: 'request_submitted' }
  },
  {
    stepId: 'condition_leave_entry',
    name: 'Check Leave Approval Mode',
    nodeType: 'condition',
    config: {
      configField: 'approvalMode',
      operator: 'eq',
      value: 'hr_only',
      trueStepId: 'approval_hr',
      falseStepId: 'approval_manager'
    }
  },
  {
    stepId: 'approval_manager',
    name: 'Manager Approval',
    nodeType: 'approval',
    config: {
      stage: 'manager_approval',
      approverSource: 'requester_manager'
    }
  },
  {
    stepId: 'condition_leave_hr_stage',
    name: 'Check HR Review Stage',
    nodeType: 'condition',
    config: {
      configField: 'approvalMode',
      operator: 'eq',
      value: 'manager_then_hr',
      trueStepId: 'approval_hr',
      falseStepId: 'completion_leave'
    }
  },
  {
    stepId: 'approval_hr',
    name: 'HR Leave Review',
    nodeType: 'approval',
    config: {
      stage: 'hr_approval',
      approverSource: 'hr_role'
    }
  },
  {
    stepId: 'completion_leave',
    name: 'Complete Leave Workflow',
    nodeType: 'completion',
    config: { finalStatus: 'approved' }
  }
];

export function buildApprovalStagesFromLeaveMode(approvalMode = 'manager_only') {
  if (approvalMode === 'hr_only') {
    return [
      {
        stageId: 'hr_approval',
        name: 'HR Approval',
        order: 1,
        approver: { type: 'role', value: 'hr' },
        condition: { enabled: false, field: '', operator: 'eq', value: null },
        required: true
      }
    ];
  }

  if (approvalMode === 'manager_then_hr') {
    return [
      {
        stageId: 'manager_approval',
        name: 'Manager Approval',
        order: 1,
        approver: { type: 'reporting_manager', value: 'manager' },
        condition: { enabled: false, field: '', operator: 'eq', value: null },
        required: true
      },
      {
        stageId: 'hr_approval',
        name: 'HR Review',
        order: 2,
        approver: { type: 'role', value: 'hr' },
        condition: { enabled: false, field: '', operator: 'eq', value: null },
        required: true
      }
    ];
  }

  return [
    {
      stageId: 'manager_approval',
      name: 'Manager Approval',
      order: 1,
      approver: { type: 'reporting_manager', value: 'manager' },
      condition: { enabled: false, field: '', operator: 'eq', value: null },
      required: true
    }
  ];
}

export function buildApprovalStagesFromThreshold(workflowType, threshold = 10000) {
  const field = workflowType === 'purchase' ? 'estimatedCost' : 'amount';
  return [
    {
      stageId: 'manager_approval',
      name: 'Manager Approval',
      order: 1,
      approver: { type: 'reporting_manager', value: 'manager' },
      condition: { enabled: false, field: '', operator: 'gte', value: null },
      required: true
    },
    {
      stageId: 'escalated_approval',
      name: 'Owner/Admin Escalated Approval',
      order: 2,
      approver: { type: 'role', value: 'owner' },
      condition: { enabled: true, field, operator: 'gte', value: Number(threshold ?? 10000) },
      required: true
    }
  ];
}

function buildDefaultConfigForType(workflowType, existingConfig = {}, defaultThreshold = 10000) {
  if (workflowType === 'leave') {
    const legacyAllowed = Array.isArray(existingConfig.allowedLeaveTypes)
      ? existingConfig.allowedLeaveTypes
      : null;

    const leaveTypes = Array.isArray(existingConfig.leaveTypes) && existingConfig.leaveTypes.length > 0
      ? existingConfig.leaveTypes
      : DEFAULT_LEAVE_TYPES.map((lt) => ({
          ...lt,
          enabled: legacyAllowed ? legacyAllowed.includes(lt.key) : lt.enabled
        }));

    return {
      approvalMode: existingConfig.approvalMode || 'manager_only',
      leaveTypes,
      allowedLeaveTypes: leaveTypes.filter((lt) => lt.enabled).map((lt) => lt.key),
      minimumNoticeDays: existingConfig.minimumNoticeDays ?? 0,
      allowPastDates: Boolean(existingConfig.allowPastDates),
      maxLeaveDays: existingConfig.maxLeaveDays ?? 30,
      documentRequirementMode: existingConfig.documentRequirementMode || 'optional',
      maxAttachmentSizeMb: Math.min(Number(existingConfig.maxAttachmentSizeMb || 5), 5),
      formConfig: {
        requireComments: Boolean(existingConfig.formConfig?.requireComments),
        allowComments: existingConfig.formConfig?.allowComments !== false
      }
    };
  }

  if (workflowType === 'expense') {
    const expenseCategories =
      Array.isArray(existingConfig.expenseCategories) && existingConfig.expenseCategories.length > 0
        ? existingConfig.expenseCategories
        : DEFAULT_EXPENSE_CATEGORIES.map((c) => ({ ...c }));

    return {
      expenseCategories,
      escalationThreshold: existingConfig.escalationThreshold ?? defaultThreshold,
      minAmount: existingConfig.minAmount ?? 1,
      maxAmount: existingConfig.maxAmount ?? 10000000,
      receiptRequirement: existingConfig.receiptRequirement || 'optional',
      receiptRequiredAboveAmount: existingConfig.receiptRequiredAboveAmount ?? 0,
      maxAttachmentSizeMb: Math.min(Number(existingConfig.maxAttachmentSizeMb || 5), 5),
      escalatedApproverRoles: existingConfig.escalatedApproverRoles || ['owner', 'admin'],
      allowHrApprover: Boolean(existingConfig.allowHrApprover),
      defaultFinanceAssigneeMembershipId:
        existingConfig.defaultFinanceAssigneeMembershipId || null,
      formConfig: {
        requireDescription: existingConfig.formConfig?.requireDescription !== false
      }
    };
  }

  const purchaseCategories =
    Array.isArray(existingConfig.purchaseCategories) && existingConfig.purchaseCategories.length > 0
      ? existingConfig.purchaseCategories
      : DEFAULT_PURCHASE_CATEGORIES.map((c) => ({ ...c }));

  return {
    purchaseCategories,
    escalationThreshold: existingConfig.escalationThreshold ?? defaultThreshold,
    maxPurchaseAmount: existingConfig.maxPurchaseAmount ?? 50000000,
    quotationRequirement: existingConfig.quotationRequirement || 'optional',
    quotationRequiredAboveAmount: existingConfig.quotationRequiredAboveAmount ?? 10000,
    supportingDocRequired: Boolean(existingConfig.supportingDocRequired),
    maxAttachmentSizeMb: Math.min(Number(existingConfig.maxAttachmentSizeMb || 5), 5),
    escalatedApproverRoles: existingConfig.escalatedApproverRoles || ['owner', 'admin'],
    allowHrApprover: Boolean(existingConfig.allowHrApprover),
    defaultProcurementAssigneeMembershipId:
      existingConfig.defaultProcurementAssigneeMembershipId || null,
    formConfig: {
      requireBusinessJustification: existingConfig.formConfig?.requireBusinessJustification !== false
    }
  };
}

/**
 * Non-destructively hydrates missing config, approvalStages, and notifications
 * onto any workflow document (supporting legacy workflows created before company config).
 */
export function hydrateWorkflowDefaults(workflowDoc) {
  if (!workflowDoc) return workflowDoc;
  const plain = typeof workflowDoc.toObject === 'function' ? workflowDoc.toObject() : { ...workflowDoc };

  const config = buildDefaultConfigForType(plain.workflowType, plain.config || {});
  const approvalStages =
    Array.isArray(plain.approvalStages) && plain.approvalStages.length > 0
      ? plain.approvalStages
      : plain.workflowType === 'leave'
      ? buildApprovalStagesFromLeaveMode(config.approvalMode)
      : buildApprovalStagesFromThreshold(plain.workflowType, config.escalationThreshold);

  const notifications = {
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...(plain.notifications || {})
  };

  const versionHistory =
    Array.isArray(plain.versionHistory) && plain.versionHistory.length > 0
      ? plain.versionHistory
      : [
          {
            version: plain.version || 1,
            name: plain.name,
            description: plain.description || '',
            isActive: plain.isActive !== false,
            config,
            approvalStages,
            notifications,
            publishedBy: plain.publishedBy || plain.updatedBy || plain.createdBy,
            publishedAt: plain.publishedAt || plain.updatedAt || plain.createdAt || new Date()
          }
        ];

  return {
    ...plain,
    config,
    approvalStages,
    notifications,
    versionHistory
  };
}

export function buildDefaultWorkflowTemplates(organizationId, createdBy, expenseThreshold = 10000) {
  const now = new Date();

  const leaveConfig = buildDefaultConfigForType('leave');
  const leaveStages = buildApprovalStagesFromLeaveMode('manager_only');

  const expenseConfig = buildDefaultConfigForType('expense', {}, expenseThreshold);
  const expenseStages = buildApprovalStagesFromThreshold('expense', expenseThreshold);

  const purchaseConfig = buildDefaultConfigForType('purchase', {}, expenseThreshold);
  const purchaseStages = buildApprovalStagesFromThreshold('purchase', expenseThreshold);

  return [
    {
      organizationId,
      name: 'Leave Approval',
      description: 'Configurable leave policy and approval workflow for employee time-off requests.',
      workflowType: 'leave',
      isActive: true,
      version: 1,
      config: leaveConfig,
      approvalStages: leaveStages,
      notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
      steps: LEAVE_WORKFLOW_STEPS,
      versionHistory: [
        {
          version: 1,
          name: 'Leave Approval',
          description: 'Configurable leave policy and approval workflow for employee time-off requests.',
          isActive: true,
          config: leaveConfig,
          approvalStages: leaveStages,
          notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
          publishedBy: createdBy,
          publishedAt: now
        }
      ],
      createdBy,
      updatedBy: createdBy,
      publishedBy: createdBy,
      publishedAt: now
    },
    {
      organizationId,
      name: 'Expense Approval',
      description:
        'Configurable expense policy with category controls, receipt rules, and threshold-based approval stages.',
      workflowType: 'expense',
      isActive: true,
      version: 1,
      config: expenseConfig,
      approvalStages: expenseStages,
      notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
      steps: [
        {
          stepId: 'trigger_expense_submitted',
          name: 'Expense Request Submitted',
          nodeType: 'trigger',
          config: { event: 'request_submitted' }
        },
        {
          stepId: 'approval_manager',
          name: 'Manager Approval',
          nodeType: 'approval',
          config: {
            stage: 'manager_approval',
            approverSource: 'requester_manager'
          }
        },
        {
          stepId: 'condition_escalation_threshold',
          name: 'Evaluate Escalation Threshold',
          nodeType: 'condition',
          config: {
            field: 'amount',
            operator: 'gte',
            configKey: 'escalationThreshold',
            trueStepId: 'approval_escalated',
            falseStepId: 'completion_expense'
          }
        },
        {
          stepId: 'approval_escalated',
          name: 'Owner/Admin Escalated Approval',
          nodeType: 'approval',
          config: {
            stage: 'escalated_approval',
            approverSource: 'escalated_role'
          }
        },
        {
          stepId: 'completion_expense',
          name: 'Complete Expense Workflow',
          nodeType: 'completion',
          config: { finalStatus: 'approved' }
        }
      ],
      versionHistory: [
        {
          version: 1,
          name: 'Expense Approval',
          description:
            'Configurable expense policy with category controls, receipt rules, and threshold-based approval stages.',
          isActive: true,
          config: expenseConfig,
          approvalStages: expenseStages,
          notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
          publishedBy: createdBy,
          publishedAt: now
        }
      ],
      createdBy,
      updatedBy: createdBy,
      publishedBy: createdBy,
      publishedAt: now
    },
    {
      organizationId,
      name: 'Purchase Request',
      description:
        'Configurable procurement policy with category rules, quotation requirements, and multi-stage approvals.',
      workflowType: 'purchase',
      isActive: true,
      version: 1,
      config: purchaseConfig,
      approvalStages: purchaseStages,
      notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
      steps: [
        {
          stepId: 'trigger_purchase_submitted',
          name: 'Purchase Request Submitted',
          nodeType: 'trigger',
          config: { event: 'request_submitted' }
        },
        {
          stepId: 'approval_manager',
          name: 'Manager Approval',
          nodeType: 'approval',
          config: {
            stage: 'manager_approval',
            approverSource: 'requester_manager'
          }
        },
        {
          stepId: 'condition_purchase_threshold',
          name: 'Evaluate Purchase Threshold',
          nodeType: 'condition',
          config: {
            field: 'estimatedCost',
            operator: 'gte',
            configKey: 'escalationThreshold',
            trueStepId: 'approval_escalated',
            falseStepId: 'completion_purchase'
          }
        },
        {
          stepId: 'approval_escalated',
          name: 'Owner/Admin Escalated Approval',
          nodeType: 'approval',
          config: {
            stage: 'escalated_approval',
            approverSource: 'escalated_role'
          }
        },
        {
          stepId: 'completion_purchase',
          name: 'Complete Purchase Workflow',
          nodeType: 'completion',
          config: { finalStatus: 'approved' }
        }
      ],
      versionHistory: [
        {
          version: 1,
          name: 'Purchase Request',
          description:
            'Configurable procurement policy with category rules, quotation requirements, and multi-stage approvals.',
          isActive: true,
          config: purchaseConfig,
          approvalStages: purchaseStages,
          notifications: { ...DEFAULT_NOTIFICATION_SETTINGS },
          publishedBy: createdBy,
          publishedAt: now
        }
      ],
      createdBy,
      updatedBy: createdBy,
      publishedBy: createdBy,
      publishedAt: now
    }
  ];
}

export async function provisionDefaultWorkflows(organizationId, createdBy, expenseThreshold = 10000) {
  const templates = buildDefaultWorkflowTemplates(organizationId, createdBy, expenseThreshold);
  const created = [];

  for (const template of templates) {
    const doc = await Workflow.findOneAndUpdate(
      { organizationId, workflowType: template.workflowType },
      { $setOnInsert: template },
      { upsert: true, new: true }
    );
    created.push(doc);
  }

  return created;
}
