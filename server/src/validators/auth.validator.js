import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password cannot exceed 72 characters'),
  organizationName: z
    .string()
    .trim()
    .min(2, 'Company name must be at least 2 characters')
    .max(120)
    .optional(),
  industry: z.string().trim().max(80).optional(),
  jobTitle: z.string().trim().max(100).optional()
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required')
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100).optional(),
  jobTitle: z.string().trim().max(100).optional()
});
