import ApiError from '../utils/ApiError.js';

const ALLOWED_EXECUTION_TRANSITIONS = {
  running: new Set(['waiting_for_approval', 'completed', 'rejected', 'failed']),
  waiting_for_approval: new Set(['waiting_for_approval', 'completed', 'rejected', 'failed']),
  completed: new Set(),
  rejected: new Set(),
  failed: new Set()
};

export function assertValidExecutionTransition(currentStatus, nextStatus) {
  const allowed = ALLOWED_EXECUTION_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.has(nextStatus)) {
    throw new ApiError(
      409,
      `Invalid workflow execution transition from "${currentStatus}" to "${nextStatus}"`
    );
  }
}

/**
 * Evaluates a predefined legacy condition node deterministically without executing arbitrary code.
 */
export function evaluateConditionStep(step, triggerData = {}, workflowConfig = {}) {
  const { field, operator, configKey, configField, value, threshold } = step.config || {};

  if (configField !== undefined) {
    const actualConfigValue = workflowConfig?.[configField];
    if (operator === 'eq') {
      return actualConfigValue === value;
    }
    if (operator === 'neq') {
      return actualConfigValue !== value;
    }
    throw new ApiError(500, `Unsupported config condition operator: ${operator}`);
  }

  const actualValue = Number(triggerData?.[field] ?? 0);
  const targetValue =
    configKey !== undefined ? Number(workflowConfig?.[configKey] ?? 0) : Number(threshold ?? 0);

  switch (operator) {
    case 'gte':
      return actualValue >= targetValue;
    case 'gt':
      return actualValue > targetValue;
    case 'lte':
      return actualValue <= targetValue;
    case 'lt':
      return actualValue < targetValue;
    case 'eq':
      return actualValue === targetValue;
    default:
      throw new ApiError(500, `Unsupported condition operator: ${operator}`);
  }
}

const NUMERIC_CONDITION_FIELDS = new Set(['amount', 'estimatedCost', 'totalDays']);
const STRING_CONDITION_FIELDS = new Set(['leaveType', 'expenseCategory', 'category', 'purchaseCategory']);

/**
 * Evaluates a structured condition on a configurable approvalStage.
 * Strictly supports explicit whitelisted fields and operators.
 */
export function evaluateStageCondition(condition, triggerData = {}) {
  if (!condition || !condition.enabled) {
    return true;
  }

  const { field, operator, value } = condition;

  if (NUMERIC_CONDITION_FIELDS.has(field)) {
    const actual = Number(triggerData?.[field] ?? 0);
    const target = Number(value ?? 0);
    if (Number.isNaN(actual) || Number.isNaN(target)) {
      throw new ApiError(500, `Invalid numeric comparison for condition field "${field}"`);
    }

    switch (operator) {
      case 'gt':
        return actual > target;
      case 'gte':
        return actual >= target;
      case 'lt':
        return actual < target;
      case 'lte':
        return actual <= target;
      case 'eq':
        return actual === target;
      case 'neq':
        return actual !== target;
      default:
        throw new ApiError(500, `Unsupported numeric operator "${operator}"`);
    }
  }

  if (STRING_CONDITION_FIELDS.has(field)) {
    const rawVal =
      field === 'purchaseCategory'
        ? triggerData?.purchaseCategory ?? triggerData?.category ?? ''
        : triggerData?.[field] ?? '';
    const actual = String(rawVal).toLowerCase();
    const target = String(value ?? '').toLowerCase();

    switch (operator) {
      case 'eq':
        return actual === target;
      case 'neq':
        return actual !== target;
      default:
        throw new ApiError(500, `Unsupported string operator "${operator}"`);
    }
  }

  throw new ApiError(500, `Unsupported condition field "${field}"`);
}
