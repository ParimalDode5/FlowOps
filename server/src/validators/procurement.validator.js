import { z } from 'zod';

export const addQuotationSchema = z.object({
  supplierName: z.string().trim().min(2, 'Supplier name is required').max(140),
  quotedAmount: z.coerce.number().positive('Quoted amount must be positive').max(50000000),
  currency: z.string().trim().toUpperCase().min(3).max(6).optional().default('INR'),
  deliveryEstimate: z.string().trim().max(140).optional().default(''),
  validityDate: z
    .string()
    .optional()
    .nullable()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Valid validity date is required'),
  comments: z.string().trim().max(600).optional().default('')
});

export const selectSupplierSchema = z.object({
  quotationId: z.string().trim().min(1, 'Quotation selection is required'),
  selectionReason: z
    .string()
    .trim()
    .min(3, 'Please document the reason for selecting this supplier')
    .max(1000)
});

export const createPurchaseOrderSchema = z.object({
  poNumber: z.string().trim().min(2, 'Purchase order number is required').max(100),
  selectedSupplier: z.string().trim().max(140).optional(),
  orderDate: z
    .string()
    .optional()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Valid order date is required'),
  expectedDeliveryDate: z
    .string()
    .optional()
    .nullable()
    .refine((val) => !val || !Number.isNaN(Date.parse(val)), 'Valid expected delivery date is required'),
  procurementNotes: z.string().trim().max(1000).optional().default('')
});

export const recordDeliverySchema = z.object({
  receivedQuantity: z.coerce.number().int().positive('Received quantity must be at least 1').max(10000),
  note: z.string().trim().max(600).optional().default('')
});

export const closePurchaseSchema = z.object({
  procurementNotes: z.string().trim().max(1000).optional().default('')
});
