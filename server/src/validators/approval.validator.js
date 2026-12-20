import { z } from 'zod';

export const approvalDecisionSchema = z.object({
  comment: z.string().trim().max(1000).optional().default('')
});

export const rejectDecisionSchema = z.object({
  comment: z.string().trim().min(3, 'Please provide a reason for rejecting this request').max(1000)
});
