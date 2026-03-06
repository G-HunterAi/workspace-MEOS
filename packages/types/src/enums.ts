// Mirror of PostgreSQL enums — keep in sync with database/migrations/001_initial_schema.sql

export const ENTITY_TYPES = [
  'llc', 'c_corp', 's_corp', 'partnership', 'sole_prop',
  'trust', 'nonprofit', 'foundation', 'holding_company', 'foreign_entity',
] as const;

export const ENTITY_STATUSES = ['active', 'inactive', 'dissolved', 'pending_formation'] as const;

export const ORG_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;

export const ENTITY_ROLES = [
  'entity_admin', 'accountant', 'compliance_officer', 'hr_manager', 'viewer',
] as const;

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'] as const;

export const ACCOUNT_SUB_TYPES = [
  // Assets
  'cash_and_equivalents', 'accounts_receivable', 'inventory', 'prepaid_expenses',
  'current_asset_other', 'fixed_asset', 'accumulated_depreciation', 'intangible_asset',
  'long_term_investment', 'other_asset',
  // Liabilities
  'accounts_payable', 'accrued_liabilities', 'short_term_debt', 'current_liability_other',
  'long_term_debt', 'deferred_revenue', 'other_liability',
  // Equity
  'common_stock', 'preferred_stock', 'additional_paid_in_capital', 'retained_earnings',
  'treasury_stock', 'other_equity',
  // Revenue
  'operating_revenue', 'other_revenue', 'gain_on_sale',
  // Expense
  'cost_of_goods_sold', 'operating_expense', 'depreciation_expense',
  'interest_expense', 'tax_expense', 'other_expense', 'loss_on_sale',
] as const;

export const JOURNAL_STATUSES = ['draft', 'posted', 'voided'] as const;

export const FILING_STATUSES = ['upcoming', 'in_progress', 'filed', 'overdue', 'exempt'] as const;

export const DOCUMENT_STATUSES = ['draft', 'active', 'archived', 'expired'] as const;

export const EMPLOYEE_STATUSES = ['active', 'terminated', 'leave', 'onboarding'] as const;

export const EMPLOYMENT_TYPES = [
  'full_time', 'part_time', 'contractor', 'intern', 'seasonal', 'temp',
] as const;

export const TRANSACTION_TYPES = [
  'debit', 'credit', 'transfer', 'fee', 'interest', 'adjustment',
] as const;

export const PERIOD_STATUSES = ['open', 'closing', 'closed', 'locked'] as const;

export const RECONCILIATION_STATUSES = ['in_progress', 'completed', 'voided'] as const;

export const NOTIFICATION_CHANNELS = ['in_app', 'email', 'both', 'none'] as const;

export const PAY_FREQUENCIES = [
  'weekly', 'biweekly', 'semi_monthly', 'monthly', 'annually',
] as const;
