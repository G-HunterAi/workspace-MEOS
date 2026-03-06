import { relations, sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  numeric,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import {
  accountTypeEnum,
  accountSubTypeEnum,
  journalStatusEnum,
  periodStatusEnum,
} from './enums';
import { organizations, entities, users } from './core';

// ── Chart of Accounts ──

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').notNull().references(() => entities.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),            // e.g., "1000", "1100", "4000"
  name: text('name').notNull(),
  description: text('description'),
  accountType: accountTypeEnum('account_type').notNull(),
  accountSubType: accountSubTypeEnum('account_sub_type').notNull(),
  parentAccountId: uuid('parent_account_id'),  // Self-referencing for hierarchy
  isActive: boolean('is_active').notNull().default(true),
  isSystemAccount: boolean('is_system_account').notNull().default(false), // Protect from deletion
  currency: text('currency').notNull().default('USD'),
  normalBalance: text('normal_balance').notNull().default('debit'), // 'debit' or 'credit'
  tags: text('tags').array().default([]),
  metadata: jsonb('metadata').default({}),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  // Unique account code per entity (soft-delete safe)
  uniqueIndex('idx_accounts_unique_code')
    .on(table.entityId, table.code)
    .where(sql`deleted_at IS NULL`),
  index('idx_accounts_org').on(table.organizationId),
  index('idx_accounts_entity').on(table.entityId),
  index('idx_accounts_type').on(table.entityId, table.accountType),
  index('idx_accounts_parent').on(table.parentAccountId),
]);

// ── Fiscal Periods ──

export const fiscalPeriods = pgTable('fiscal_periods', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').notNull().references(() => entities.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),           // e.g., "January 2026", "Q1 2026", "FY 2026"
  startDate: text('start_date').notNull(), // DATE as text for Drizzle compatibility
  endDate: text('end_date').notNull(),
  status: periodStatusEnum('status').notNull().default('open'),
  version: integer('version').notNull().default(1),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedBy: uuid('closed_by').references(() => users.id),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
}, (table) => [
  uniqueIndex('idx_fiscal_periods_unique')
    .on(table.entityId, table.startDate, table.endDate),
  index('idx_fiscal_periods_entity').on(table.entityId),
  index('idx_fiscal_periods_status').on(table.entityId, table.status),
]);

// ── Journal Entries ──

export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').notNull().references(() => entities.id, { onDelete: 'cascade' }),
  fiscalPeriodId: uuid('fiscal_period_id').notNull().references(() => fiscalPeriods.id),
  entryNumber: text('entry_number'),       // Auto-generated sequential number
  date: text('date').notNull(),            // Journal entry date
  description: text('description').notNull(),
  memo: text('memo'),
  status: journalStatusEnum('status').notNull().default('draft'),
  source: text('source').default('manual'), // 'manual', 'recurring', 'import', 'intercompany', 'system'
  referenceNumber: text('reference_number'),
  currency: text('currency').notNull().default('USD'),
  exchangeRate: numeric('exchange_rate', { precision: 19, scale: 8 }).default('1.00000000'),
  reversalOf: uuid('reversal_of'),         // Points to voided entry this reverses
  attachments: jsonb('attachments').default([]),
  metadata: jsonb('metadata').default({}),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  postedBy: uuid('posted_by').references(() => users.id),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedBy: uuid('voided_by').references(() => users.id),
  voidReason: text('void_reason'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('idx_journal_entries_number')
    .on(table.entityId, table.entryNumber)
    .where(sql`deleted_at IS NULL`),
  index('idx_journal_entries_org').on(table.organizationId),
  index('idx_journal_entries_entity').on(table.entityId),
  index('idx_journal_entries_period').on(table.fiscalPeriodId),
  index('idx_journal_entries_status').on(table.entityId, table.status),
  index('idx_journal_entries_date').on(table.entityId, table.date),
  index('idx_journal_entries_source').on(table.entityId, table.source),
]);

// ── Journal Lines (double-entry) ──

export const journalLines = pgTable('journal_lines', {
  id: uuid('id').primaryKey().defaultRandom(),
  journalEntryId: uuid('journal_entry_id').notNull().references(() => journalEntries.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id').notNull().references(() => accounts.id),
  description: text('description'),
  debit: numeric('debit', { precision: 19, scale: 4 }).notNull().default('0.0000'),
  credit: numeric('credit', { precision: 19, scale: 4 }).notNull().default('0.0000'),
  currency: text('currency').notNull().default('USD'),
  exchangeRate: numeric('exchange_rate', { precision: 19, scale: 8 }).default('1.00000000'),
  baseCurrencyDebit: numeric('base_currency_debit', { precision: 19, scale: 4 }),
  baseCurrencyCredit: numeric('base_currency_credit', { precision: 19, scale: 4 }),
  lineOrder: integer('line_order').notNull().default(0),
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
}, (table) => [
  index('idx_journal_lines_entry').on(table.journalEntryId),
  index('idx_journal_lines_account').on(table.accountId),
]);

// ── Recurring Journal Templates ──

export const recurringJournalTemplates = pgTable('recurring_journal_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  entityId: uuid('entity_id').notNull().references(() => entities.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  frequency: text('frequency').notNull(),  // 'monthly', 'quarterly', 'annually'
  dayOfMonth: integer('day_of_month'),
  nextRunDate: text('next_run_date'),
  isActive: boolean('is_active').notNull().default(true),
  templateLines: jsonb('template_lines').notNull().default([]), // Array of {accountId, debit, credit, description}
  metadata: jsonb('metadata').default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (table) => [
  index('idx_recurring_templates_entity').on(table.entityId),
]);

// ══════════════════════════════════════════════
// RELATIONS
// ══════════════════════════════════════════════

export const accountsRelations = relations(accounts, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [accounts.organizationId],
    references: [organizations.id],
  }),
  entity: one(entities, {
    fields: [accounts.entityId],
    references: [entities.id],
  }),
  parentAccount: one(accounts, {
    fields: [accounts.parentAccountId],
    references: [accounts.id],
    relationName: 'accountHierarchy',
  }),
  childAccounts: many(accounts, { relationName: 'accountHierarchy' }),
  journalLines: many(journalLines),
  createdByUser: one(users, {
    fields: [accounts.createdBy],
    references: [users.id],
    relationName: 'accountCreator',
  }),
  updatedByUser: one(users, {
    fields: [accounts.updatedBy],
    references: [users.id],
    relationName: 'accountUpdater',
  }),
}));

export const fiscalPeriodsRelations = relations(fiscalPeriods, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [fiscalPeriods.organizationId],
    references: [organizations.id],
  }),
  entity: one(entities, {
    fields: [fiscalPeriods.entityId],
    references: [entities.id],
  }),
  journalEntries: many(journalEntries),
}));

export const journalEntriesRelations = relations(journalEntries, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [journalEntries.organizationId],
    references: [organizations.id],
  }),
  entity: one(entities, {
    fields: [journalEntries.entityId],
    references: [entities.id],
  }),
  fiscalPeriod: one(fiscalPeriods, {
    fields: [journalEntries.fiscalPeriodId],
    references: [fiscalPeriods.id],
  }),
  lines: many(journalLines),
  createdByUser: one(users, {
    fields: [journalEntries.createdBy],
    references: [users.id],
    relationName: 'journalCreator',
  }),
  postedByUser: one(users, {
    fields: [journalEntries.postedBy],
    references: [users.id],
    relationName: 'journalPoster',
  }),
  reversedEntry: one(journalEntries, {
    fields: [journalEntries.reversalOf],
    references: [journalEntries.id],
    relationName: 'journalReversal',
  }),
  voidedByUser: one(users, {
    fields: [journalEntries.voidedBy],
    references: [users.id],
    relationName: 'journalVoider',
  }),
}));

export const journalLinesRelations = relations(journalLines, ({ one }) => ({
  journalEntry: one(journalEntries, {
    fields: [journalLines.journalEntryId],
    references: [journalEntries.id],
  }),
  account: one(accounts, {
    fields: [journalLines.accountId],
    references: [accounts.id],
  }),
}));

export const recurringJournalTemplatesRelations = relations(recurringJournalTemplates, ({ one }) => ({
  organization: one(organizations, {
    fields: [recurringJournalTemplates.organizationId],
    references: [organizations.id],
  }),
  entity: one(entities, {
    fields: [recurringJournalTemplates.entityId],
    references: [entities.id],
  }),
  createdByUser: one(users, {
    fields: [recurringJournalTemplates.createdBy],
    references: [users.id],
    relationName: 'recurringTemplateCreator',
  }),
  updatedByUser: one(users, {
    fields: [recurringJournalTemplates.updatedBy],
    references: [users.id],
    relationName: 'recurringTemplateUpdater',
  }),
}));
