import { pgEnum } from 'drizzle-orm/pg-core';

export const entityTypeEnum = pgEnum('entity_type', [
  'llc', 'c_corp', 's_corp', 'partnership', 'sole_prop',
  'trust', 'nonprofit', 'foundation', 'holding_company', 'foreign_entity',
]);

export const entityStatusEnum = pgEnum('entity_status', [
  'active', 'inactive', 'dissolved', 'pending_formation',
]);

export const orgRoleEnum = pgEnum('org_role', [
  'owner', 'admin', 'member', 'viewer',
]);

export const entityRoleEnum = pgEnum('entity_role', [
  'entity_admin', 'accountant', 'compliance_officer', 'hr_manager', 'viewer',
]);

export const accountTypeEnum = pgEnum('account_type', [
  'asset', 'liability', 'equity', 'revenue', 'expense',
]);

export const accountSubTypeEnum = pgEnum('account_sub_type', [
  'cash_and_equivalents', 'accounts_receivable', 'inventory', 'prepaid_expenses',
  'current_asset_other', 'fixed_asset', 'accumulated_depreciation', 'intangible_asset',
  'long_term_investment', 'other_asset',
  'accounts_payable', 'accrued_liabilities', 'short_term_debt', 'current_liability_other',
  'long_term_debt', 'deferred_revenue', 'other_liability',
  'common_stock', 'preferred_stock', 'additional_paid_in_capital', 'retained_earnings',
  'treasury_stock', 'other_equity',
  'operating_revenue', 'other_revenue', 'gain_on_sale',
  'cost_of_goods_sold', 'operating_expense', 'depreciation_expense',
  'interest_expense', 'tax_expense', 'other_expense', 'loss_on_sale',
]);

export const journalStatusEnum = pgEnum('journal_status', [
  'draft', 'posted', 'voided',
]);

export const filingStatusEnum = pgEnum('filing_status', [
  'upcoming', 'in_progress', 'filed', 'overdue', 'exempt',
]);

export const documentStatusEnum = pgEnum('document_status', [
  'draft', 'active', 'archived', 'expired',
]);

export const employeeStatusEnum = pgEnum('employee_status', [
  'active', 'terminated', 'leave', 'onboarding',
]);

export const employmentTypeEnum = pgEnum('employment_type', [
  'full_time', 'part_time', 'contractor', 'intern', 'seasonal', 'temp',
]);

export const transactionTypeEnum = pgEnum('transaction_type', [
  'debit', 'credit', 'transfer', 'fee', 'interest', 'adjustment',
]);

export const periodStatusEnum = pgEnum('period_status', [
  'open', 'closing', 'closed', 'locked',
]);

export const reconciliationStatusEnum = pgEnum('reconciliation_status', [
  'in_progress', 'completed', 'voided',
]);

export const notificationChannelEnum = pgEnum('notification_channel', [
  'in_app', 'email', 'both', 'none',
]);

export const payFrequencyEnum = pgEnum('pay_frequency', [
  'weekly', 'biweekly', 'semi_monthly', 'monthly', 'annually',
]);
