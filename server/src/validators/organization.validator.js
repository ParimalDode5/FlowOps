import { z } from 'zod';

const isoCurrencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter uppercase ISO code (e.g. INR, USD, GBP)')
  .optional();

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(120),
  industry: z.string().trim().max(80).optional(),
  currency: isoCurrencySchema
});

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  industry: z.string().trim().max(80).optional(),
  currency: isoCurrencySchema,
  settings: z
    .object({
      expenseEscalationThreshold: z.coerce.number().min(0).optional(),
      leaveAdvanceNoticeDays: z.coerce.number().int().min(0).max(90).optional()
    })
    .optional()
});

export const transferOwnershipSchema = z.object({
  newOwnerUserId: z.string().trim().min(1, 'New owner user ID is required')
});

export const createMemberSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(8, 'Temporary password must be at least 8 characters').max(72),
  role: z.enum(['admin', 'hr', 'manager', 'employee']),
  capabilities: z.array(z.enum(['finance', 'procurement'])).optional().default([]),
  department: z.string().trim().min(1).max(80).default('General'),
  jobTitle: z.string().trim().max(100).optional(),
  managerId: z.string().trim().optional().nullable()
});

export const updateMemberSchema = z.object({
  role: z.enum(['admin', 'hr', 'manager', 'employee']).optional(),
  capabilities: z.array(z.enum(['finance', 'procurement'])).optional(),
  department: z.string().trim().min(1).max(80).optional(),
  managerId: z.string().trim().optional().nullable(),
  status: z.enum(['active', 'inactive']).optional()
});
