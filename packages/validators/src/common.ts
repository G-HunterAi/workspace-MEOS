import { z } from 'zod';

// ── UUID ──
export const uuidSchema = z.string().uuid('Invalid UUID format');

// ── UUID route parameter ──
export const uuidParamSchema = z.object({
  id: uuidSchema,
});

// ── Pagination (offset-based) ──
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export type PaginationInput = z.infer<typeof paginationSchema>;

// ── Cursor-based pagination (for high-volume endpoints) ──
export const cursorPaginationSchema = z.object({
  cursor: z.string().optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type CursorPaginationInput = z.infer<typeof cursorPaginationSchema>;

// ── Date range filter ──
export const dateRangeSchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).refine(
  (data) => {
    if (data.from && data.to) return data.from <= data.to;
    return true;
  },
  { message: 'from date must be before to date' },
);

export type DateRangeInput = z.infer<typeof dateRangeSchema>;

// ── Money ──
export const moneySchema = z
  .string()
  .regex(/^\d+(\.\d{1,4})?$/, 'Invalid money format — use up to 4 decimal places')
  .or(z.number())
  .transform((val) => String(val));

// ── Search query ──
export const searchQuerySchema = z.object({
  q: z.string().min(1).max(500),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type SearchQueryInput = z.infer<typeof searchQuerySchema>;

// ── Optimistic locking version ──
export const versionSchema = z.object({
  version: z.coerce.number().int().min(1),
});

// ── Include/expand parameter ──
export const includeSchema = z
  .string()
  .optional()
  .transform((val) => val?.split(',').map((s) => s.trim()).filter(Boolean) ?? []);

// ── Idempotency key header ──
export const idempotencyKeySchema = z.string().uuid('Idempotency-Key must be a valid UUID');

// ── Common string fields ──
export const nameSchema = z.string().trim().min(1, 'Name is required').max(255);
export const emailSchema = z.string().trim().email().max(255);
export const slugSchema = z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');
export const phoneSchema = z.string().trim().max(20).optional();

// ── Address ──
export const addressSchema = z.object({
  line1: z.string().trim().min(1).max(255),
  line2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().min(2).max(2).default('US'),
}).strict();

export type AddressInput = z.infer<typeof addressSchema>;

// ── Date string (YYYY-MM-DD) ──
export const dateStringSchema = z.string().regex(
  /^\d{4}-\d{2}-\d{2}$/,
  'Date must be YYYY-MM-DD format',
);

// ── Exchange rate (up to 8 decimal places) ──
export const exchangeRateSchema = z.string()
  .regex(/^\d+(\.\d{1,8})?$/, 'Invalid exchange rate format')
  .default('1.00000000');
