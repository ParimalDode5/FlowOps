import { z } from 'zod';

const approverSchema = z.object({
  type: z.enum(['reporting_manager', 'role', 'capability', 'user']),
  value: z.string().trim().min(1)
});

const conditionSchema = z.object({
  enabled: z.boolean().default(false),
  field: z.string().trim().optional().default(''),
  operator: z.string().trim().optional().default('gt'),
  value: z.union([z.string(), z.number(), z.null()]).optional().default(null)
});

const approvalStageSchema = z.object({
  stageId: z.string().trim().optional(),
  name: z.string().trim().min(2).max(120),
  order: z.coerce.number().int().min(1).optional(),
  approver: approverSchema,
  condition: conditionSchema.optional(),
  deadlineHours: z.coerce.number().min(0).max(720).nullable().optional(),
  requireComment: z.boolean().optional().default(false),
  required: z.boolean().optional().default(true)
});

const notificationsSchema = z.object({
  notifySubmitterOnSubmit: z.boolean().optional(),
  notifyApproversOnAssign: z.boolean().optional(),
  notifyRequesterOnDecision: z.boolean().optional(),
  notifyAdminsOnFailure: z.boolean().optional()
});

const graphNodeSchema = z.object({
  id: z.string().trim().min(1),
  type: z.enum(['trigger', 'condition', 'approval', 'action', 'end']),
  label: z.string().trim().max(120).optional().default(''),
  position: z
    .object({
      x: z.coerce.number().default(0),
      y: z.coerce.number().default(0)
    })
    .optional(),
  config: z.record(z.any()).optional().default({}),
  metadata: z.record(z.any()).optional().default({})
});

const graphEdgeSchema = z.object({
  id: z.string().trim().optional(),
  source: z.string().trim().min(1),
  target: z.string().trim().min(1),
  sourceHandle: z.string().trim().nullable().optional(),
  label: z.string().trim().max(60).optional().default(''),
  metadata: z.record(z.any()).optional().default({})
});

export const updateWorkflowSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
  executionMode: z.enum(['linear', 'graph']).optional(),
  config: z.record(z.any()).optional(),
  approvalStages: z.array(approvalStageSchema).optional(),
  graph: z
    .object({
      nodes: z.array(graphNodeSchema),
      edges: z.array(graphEdgeSchema)
    })
    .optional(),
  notifications: notificationsSchema.optional()
});

export const updateWorkflowStatusSchema = z.object({
  isActive: z.boolean()
});
