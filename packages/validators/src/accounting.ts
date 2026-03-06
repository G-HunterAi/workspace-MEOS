import { z } from 'zod';
import { ACCOUNT_TYPES, ACCOUNT_SUB_TYPES, JOURNAL_STATUSES, PERIOD_STATUSES } from '@meos/types';
import { uuidSchema, nameSchema, moneySchema, versionSchema, dateRangeSchema, dateStringSchema, exchangeRateSchema } from './common';

// ── Accounts ──

export const createAccountSchema = z.object({
  code: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9.-]+$/, 'Account code must be alphanumeric'),
  name: nameSchema,
  description: z.string().trim().max(500).optional(),
  accountType: z.enum(ACCOUNT_TYPES),
  accountSubType: z.enum(ACCOUNT_SUB_TYPES),
  parentAccountId: uuidSchema.optional(),
  currency: z.string().length(3).default('USD'),
  normalBalance: z.enum(['debit', 'credit']).default('debit'),
  tags: z.array(z.string().max(50)).max(20).optional(),
  metadata: z.record(z.unknown()).optional(),
}).strict();

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = createAccountSchema
  .partial()
  .merge(versionSchema)
  .strict();

export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const accountFilterSchema = z.object({
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  accountSubType: z.enum(ACCOUNT_SUB_TYPES).optional(),
  parentAccountId: uuidSchema.optional(),
  isActive: z.coerce.boolean().optional(),
  search: z.string().max(255).optional(),
  includeInactive: z.coerce.boolean().default(false),
});

export type AccountFilterInput = z.infer<typeof accountFilterSchema>;

// ── Fiscal Periods ──

export const createFiscalPeriodSchema = z.object({
  name: nameSchema,
  startDate: dateStringSchema,
  endDate: dateStringSchema,
  metadata: z.record(z.unknown()).optional(),
}).strict().refine(
  (data) => data.startDate < data.endDate,
  { message: 'Start date must be before end date' },
);

export type CreateFiscalPeriodInput = z.infer<typeof createFiscalPeriodSchema>;

export const updateFiscalPeriodStatusSchema = z.object({
  status: z.enum(PERIOD_STATUSES),
}).merge(versionSchema).strict();

export type UpdateFiscalPeriodStatusInput = z.infer<typeof updateFiscalPeriodStatusSchema>;

export const fiscalPeriodFilterSchema = z.object({
  status: z.enum(PERIOD_STATUSES).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type FiscalPeriodFilterInput = z.infer<typeof fiscalPeriodFilterSchema>;

// ── Journal Entries ──

export const journalLineSchema = z.object({
  accountId: uuidSchema,
  description: z.string().trim().max(500).optional(),
  debit: moneySchema.default('0.0000'),
  credit: moneySchema.default('0.0000'),
  currency: z.string().length(3).default('USD'),
  exchangeRate: exchangeRateSchema,
}).refine(
  (line) => {
    const debit = parseFloat(String(line.debit));
    const credit = parseFloat(String(line.credit));
    // Each line must have either a debit OR credit, not both
    return (debit > 0 && credit === 0) || (debit === 0 && credit > 0);
  },
  { message: 'Each line must have either a debit or credit amount, not both' },
);

export type JournalLineInput = z.infer<typeof journalLineSchema>;

export const createJournalEntrySchema = z.object({
  fiscalPeriodId: uuidSchema,
  date: dateStringSchema,
  description: z.string().trim().min(1).max(500),
  memo: z.string().trim().max(2000).optional(),
  source: z.enum(['manual', 'recurring', 'import', 'intercompany', 'system']).default('manual'),
  referenceNumber: z.string().trim().max(50).optional(),
  currency: z.string().length(3).default('USD'),
  exchangeRate: exchangeRateSchema,
  lines: z.array(journalLineSchema).min(2, 'Journal entry must have at least 2 lines'),
  attachments: z.array(z.record(z.unknown())).optional(),
  metadata: z.record(z.unknown()).optional(),
}).strict().refine(
  (entry) => {
    // Debits must equal credits
    const totalDebits = entry.lines.reduce((sum, line) => sum + parseFloat(String(line.debit)), 0);
    const totalCredits = entry.lines.reduce((sum, line) => sum + parseFloat(String(line.credit)), 0);
    return Math.abs(totalDebits - totalCredits) < 0.0001; // Floating point tolerance
  },
  { message: 'Journal entry must be balanced: total debits must equal total credits' },
);

export type CreateJournalEntryInput = z.infer<typeof createJournalEntrySchema>;

export const updateJournalEntrySchema = z.object({
  description: z.string().trim().min(1).max(500).optional(),
  memo: z.string().trim().max(2000).optional(),
  referenceNumber: z.string().trim().max(50).optional(),
  lines: z.array(journalLineSchema).min(2).optional(),
  attachments: z.array(z.record(z.unknown())).optional(),
  metadata: z.record(z.unknown()).optional(),
}).merge(versionSchema).strict();

export type UpdateJournalEntryInput = z.infer<typeof updateJournalEntrySchema>;

export const journalEntryFilterSchema = z.object({
  status: z.enum(JOURNAL_STATUSES).optional(),
  source: z.enum(['manual', 'recurring', 'import', 'intercompany', 'system']).optional(),
  fiscalPeriodId: uuidSchema.optional(),
  fromDate: dateStringSchema.optional(),
  toDate: dateStringSchema.optional(),
  search: z.string().max(255).optional(),
  accountId: uuidSchema.optional(), // Filter entries containing this account in lines
});

export type JournalEntryFilterInput = z.infer<typeof journalEntryFilterSchema>;

// ── Post / Void actions ──

export const postJournalEntrySchema = z.object({
  version: z.coerce.number().int().min(1),
}).strict();

export type PostJournalEntryInput = z.infer<typeof postJournalEntrySchema>;

export const voidJournalEntrySchema = z.object({
  reason: z.string().trim().min(1).max(500),
  version: z.coerce.number().int().min(1),
}).strict();

export type VoidJournalEntryInput = z.infer<typeof voidJournalEntrySchema>;

// ── Trial Balance / Report params ──

export const trialBalanceParamsSchema = z.object({
  asOfDate: dateStringSchema,
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  includeZeroBalances: z.coerce.boolean().default(false),
});

export type TrialBalanceParamsInput = z.infer<typeof trialBalanceParamsSchema>;

export const generalLedgerParamsSchema = z.object({
  accountId: uuidSchema,
  fromDate: dateStringSchema,
  toDate: dateStringSchema,
});

export type GeneralLedgerParamsInput = z.infer<typeof generalLedgerParamsSchema>;
