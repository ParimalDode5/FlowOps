import { z } from 'zod';

const leavePayloadSchema = z
  .object({
    leaveType: z.string().trim().min(1, 'Leave type is required').max(60),
    startDate: z.string().refine((val) => !Number.isNaN(Date.parse(val)), 'Valid start date is required'),
    endDate: z.string().refine((val) => !Number.isNaN(Date.parse(val)), 'Valid end date is required'),
    reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(600),
    comments: z.string().trim().max(600).optional().default('')
  })
  .refine(
    (data) => new Date(data.endDate) >= new Date(data.startDate),
    {
      message: 'End date cannot be before start date',
      path: ['endDate']
    }
  );

const expensePayloadSchema = z.object({
  expenseTitle: z.string().trim().min(3, 'Expense title is required').max(140),
  expenseCategory: z.string().trim().min(1, 'Expense category is required').max(60),
  amount: z.coerce.number().positive('Expense amount must be greater than zero').max(10000000),
  currency: z.string().trim().toUpperCase().min(3).max(6).optional(),
  expenseDate: z.string().refine((val) => !Number.isNaN(Date.parse(val)), 'Valid expense date is required'),
  description: z.string().trim().max(1000).optional().default(''),
  businessJustification: z.string().trim().max(1000).optional().default(''),
  costCenter: z.string().trim().max(80).optional().default('')
});

const purchasePayloadSchema = z.object({
  itemName: z.string().trim().min(2, 'Item name is required').max(140),
  description: z.string().trim().max(1000).optional().default(''),
  category: z.string().trim().min(1, 'Purchase category is required').max(60),
  quantity: z.coerce.number().int().positive('Quantity must be at least 1').max(10000),
  unitPrice: z.coerce.number().positive().max(50000000).optional(),
  estimatedCost: z.coerce.number().positive('Estimated cost must be greater than zero').max(50000000),
  currency: z.string().trim().toUpperCase().min(3).max(6).optional(),
  businessJustification: z.string().trim().max(1000).optional().default(''),
  costCenter: z.string().trim().max(80).optional().default(''),
  requiredByDate: z
    .string()
    .optional()
    .nullable()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Valid required-by date is required'),
  preferredVendor: z.string().trim().max(140).optional().default('')
});

export function validateRequestPayload(requestType, rawPayload) {
  const map = {
    leave: leavePayloadSchema,
    expense: expensePayloadSchema,
    purchase: purchasePayloadSchema
  };

  const schema = map[requestType];
  if (!schema) {
    return {
      success: false,
      errors: [{ field: 'requestType', message: 'Unsupported request type' }]
    };
  }

  const parsed = schema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message
      }))
    };
  }

  return { success: true, data: parsed.data };
}

export const createRequestBaseSchema = z.object({
  requestType: z.enum(['leave', 'expense', 'purchase']),
  idempotencyKey: z.string().trim().max(100).optional()
});
