import { z } from 'zod';

export const financeReviewSchema = z.object({
  policyCompliant: z.boolean().optional(),
  financeNotes: z.string().trim().max(1000).optional().default('')
});

export const requestExpenseInfoSchema = z.object({
  message: z
    .string()
    .trim()
    .min(5, 'Please provide at least 5 characters explaining the required information')
    .max(1000)
});

export const respondExpenseInfoSchema = z.object({
  responseNote: z
    .string()
    .trim()
    .min(2, 'Please provide an explanation or update for Finance')
    .max(1000)
});

export const updateReimbursementSchema = z
  .object({
    reimbursementStatus: z.enum([
      'pending_payment',
      'processing',
      'paid',
      'payment_failed',
      'on_hold'
    ]),
    transactionReference: z.string().trim().max(140).optional().default(''),
    paymentDate: z
      .string()
      .optional()
      .nullable()
      .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Valid payment date is required'),
    note: z.string().trim().max(600).optional().default('')
  })
  .refine(
    (data) =>
      data.reimbursementStatus !== 'paid' ||
      String(data.transactionReference || '').trim().length >= 3,
    {
      message: 'A valid transaction reference (at least 3 characters) is required when marking an expense as Paid',
      path: ['transactionReference']
    }
  );
