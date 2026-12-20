import { z } from 'zod';

export const updateLeavePolicySchema = z.object({
  approvalMode: z.enum(['manager_only', 'manager_then_hr', 'hr_only', 'custom']).optional(),
  leaveTypes: z.array(z.record(z.any())).optional(),
  allowedLeaveTypes: z.array(z.string().trim().min(1)).min(1).optional(),
  minimumNoticeDays: z.coerce.number().int().min(0).max(90).optional(),
  allowPastDates: z.boolean().optional(),
  maxLeaveDays: z.coerce.number().int().min(1).max(365).optional(),
  documentRequirementMode: z.enum(['optional', 'mandatory', 'conditional']).optional(),
  maxAttachmentSizeMb: z.coerce.number().min(1).max(5).optional(),
  approvalStages: z.array(z.record(z.any())).optional(),
  notifications: z.record(z.boolean()).optional(),
  isActive: z.boolean().optional()
});
