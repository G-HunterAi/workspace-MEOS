# Database Schema Design — Multi-Entity OS

## Overview

PostgreSQL 16 with multi-tenant architecture. Every table scoped to `organization_id`.
Entity-level tables additionally scoped to `entity_id`. UUIDs throughout, soft deletes,
full audit trail.

**Required extensions:** `pgcrypto` (UUID generation, EIN encryption), `citext` (case-insensitive email/slug matching).

**Key design principles:**
- Currencies use `TEXT` + FK to `supported_currencies` (not enums) for easy extensibility
- All unique constraints on soft-deletable tables are **partial** (`WHERE deleted_at IS NULL`)
- Critical tables use `version INTEGER` for optimistic locking
- Sensitive identifiers (EIN) are encrypted at rest with last-4 exposed for display
- Audit log is **append-only / immutable** (no UPDATE or DELETE)
- RLS enabled on **all** tenant-scoped tables, not just entities

---

## Entity-Relationship Summary

```
organizations ─┬─► entities ─┬─► accounts (chart of accounts)
               │             ├─► journal_entries ─┬─► journal_lines
               │             │                    └─► journal_entry_attachments ─► documents
               │             ├─► recurring_journal_templates
               │             ├─► documents
               │             ├─► compliance_filings
               │             ├─► filing_types (reference)
               │             ├─► people ─► compensation_history
               │             ├─► departments
               │             ├─► bank_accounts ─┬─► bank_transactions
               │             │                  └─► bank_reconciliations
               │             ├─► payroll_runs ─► payroll_items
               │             ├─► intercompany_transactions
               │             └─► consolidated_account_mappings
               │
               ├─► users (via Clerk)
               ├─► org_memberships (user ↔ org)
               ├─► entity_memberships (user ↔ entity + role)
               ├─► notification_preferences
               ├─► idempotency_keys
               ├─► supported_currencies (reference)
               └─► plan_limits (reference)
```

---

## Enums

```sql
CREATE TYPE entity_type AS ENUM (
  'llc', 'c_corp', 's_corp', 'partnership', 'sole_prop',
  'trust', 'nonprofit', 'foundation', 'holding_company', 'foreign_entity'
);

CREATE TYPE entity_status AS ENUM ('active', 'inactive', 'dissolved', 'pending_formation');

CREATE TYPE org_role AS ENUM ('owner', 'admin', 'member', 'viewer');

CREATE TYPE entity_role AS ENUM (
  'entity_admin', 'accountant', 'compliance_officer', 'hr_manager', 'viewer'
);

CREATE TYPE account_type AS ENUM ('asset', 'liability', 'equity', 'revenue', 'expense');

-- NEW: Account sub-types for proper financial statement categorization
CREATE TYPE account_sub_type AS ENUM (
  -- Assets
  'cash_and_equivalents', 'accounts_receivable', 'inventory', 'prepaid_expenses',
  'current_asset_other', 'fixed_asset', 'accumulated_depreciation', 'intangible_asset',
  'long_term_investment', 'other_asset',
  -- Liabilities
  'accounts_payable', 'accrued_liabilities', 'short_term_debt', 'current_liability_other',
  'long_term_debt', 'deferred_revenue', 'other_liability',
  -- Equity
  'common_stock', 'preferred_stock', 'additional_paid_in_capital', 'retained_earnings',
  'treasury_stock', 'other_equity',
  -- Revenue
  'operating_revenue', 'other_revenue', 'gain_on_sale',
  -- Expense
  'cost_of_goods_sold', 'operating_expense', 'depreciation_expense',
  'interest_expense', 'tax_expense', 'other_expense', 'loss_on_sale'
);

CREATE TYPE journal_status AS ENUM ('draft', 'posted', 'voided');

CREATE TYPE filing_status AS ENUM ('upcoming', 'in_progress', 'filed', 'overdue', 'exempt');

CREATE TYPE document_status AS ENUM ('draft', 'active', 'archived', 'expired');

CREATE TYPE employee_status AS ENUM ('active', 'terminated', 'leave', 'onboarding');

-- NEW: Typed enum instead of free-text
CREATE TYPE employment_type AS ENUM (
  'full_time', 'part_time', 'contractor', 'intern', 'seasonal', 'temp'
);

CREATE TYPE transaction_type AS ENUM ('debit', 'credit', 'transfer', 'fee', 'interest', 'adjustment');

CREATE TYPE period_status AS ENUM ('open', 'closing', 'closed', 'locked');

-- NEW: For bank reconciliation workflow tracking
CREATE TYPE reconciliation_status AS ENUM ('in_progress', 'completed', 'voided');

-- NEW: Per-user notification routing
CREATE TYPE notification_channel AS ENUM ('in_app', 'email', 'both', 'none');

-- NEW: Compensation frequency tracking
CREATE TYPE pay_frequency AS ENUM ('weekly', 'biweekly', 'semi_monthly', 'monthly', 'annually');
```

> **Note on `currency_code`:** The original `currency_code` ENUM has been **removed**. Currencies
> are now `TEXT` columns with a foreign key to the `supported_currencies` reference table. PostgreSQL
> enums are painful to extend (`ALTER TYPE ADD VALUE` cannot run inside transactions), so using
> `TEXT` + FK allows adding currencies via a simple `INSERT` into the reference table.

---

## Reference Tables

### supported_currencies

Replaces the former `currency_code` ENUM. All currency columns (`default_currency`, `currency`, etc.)
now reference this table via FK.

```sql
CREATE TABLE supported_currencies (
  code            TEXT PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name            TEXT NOT NULL,
  symbol          TEXT NOT NULL,
  decimal_places  INTEGER NOT NULL DEFAULT 2,
  is_active       BOOLEAN DEFAULT TRUE
);
```

Seeded with: USD, EUR, GBP, CAD, AUD, JPY, CHF, MXN, BRL, INR, CNY, SGD, HKD, NZD, SEK, NOK, DKK, ZAR, AED, KRW.

### filing_types

Reference table for compliance filing definitions. Links filing requirements to entity types and jurisdictions.

```sql
CREATE TABLE filing_types (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                TEXT UNIQUE NOT NULL,
  name                TEXT NOT NULL,
  jurisdiction        TEXT NOT NULL,
  entity_types        entity_type[] NOT NULL,
  frequency           TEXT NOT NULL CHECK (frequency IN ('annual','quarterly','monthly','one_time')),
  default_reminder_days INTEGER[] DEFAULT '{30,14,7,1}',
  authority           TEXT NOT NULL,
  is_active           BOOLEAN DEFAULT TRUE,
  created_at          TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Plan & Billing

### plan_limits

Feature gating and quota enforcement per subscription tier. The `organizations.plan` column
references this table.

```sql
CREATE TABLE plan_limits (
  plan                TEXT PRIMARY KEY,
  display_name        TEXT NOT NULL,
  max_entities        INTEGER NOT NULL DEFAULT 3,
  max_users           INTEGER NOT NULL DEFAULT 5,
  max_documents_gb    NUMERIC(10,2) NOT NULL DEFAULT 1.00,
  max_bank_accounts   INTEGER NOT NULL DEFAULT 3,
  features            TEXT[] DEFAULT '{}',
  price_monthly_cents INTEGER NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);
```

Seeded tiers: `starter` (free, 3 entities), `growth` ($49/mo, 10 entities), `business` ($149/mo, 50 entities), `enterprise` ($499/mo, unlimited — represented as `-1`).

---

## Core Tables

### organizations
```sql
CREATE TABLE organizations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_org_id    TEXT UNIQUE NOT NULL,
  name            TEXT NOT NULL,
  slug            CITEXT UNIQUE NOT NULL,                               -- case-insensitive via citext
  plan            TEXT NOT NULL DEFAULT 'starter' REFERENCES plan_limits(plan),
  settings        JSONB DEFAULT '{}',
  default_currency TEXT NOT NULL DEFAULT 'USD' REFERENCES supported_currencies(code),  -- NEW: org-level default
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_organizations_clerk ON organizations(clerk_org_id);
CREATE INDEX idx_organizations_slug ON organizations(slug);
```

### users
```sql
CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id   TEXT UNIQUE NOT NULL,
  email           CITEXT NOT NULL,                                       -- CHANGED: citext for case-insensitive matching
  full_name       TEXT NOT NULL,
  avatar_url      TEXT,
  timezone        TEXT DEFAULT 'America/New_York',                       -- NEW: for date/time display
  locale          TEXT DEFAULT 'en-US',                                  -- NEW: for number/currency formatting
  preferences     JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_users_clerk ON users(clerk_user_id);
CREATE INDEX idx_users_email ON users(email);
```

### org_memberships
```sql
CREATE TABLE org_memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            org_role NOT NULL DEFAULT 'member',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX idx_org_members_org ON org_memberships(organization_id);
CREATE INDEX idx_org_members_user ON org_memberships(user_id);
```

### entities
```sql
CREATE TABLE entities (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  legal_name        TEXT NOT NULL,
  entity_type       entity_type NOT NULL,
  status            entity_status NOT NULL DEFAULT 'active',
  jurisdiction      TEXT NOT NULL,
  formation_date    DATE,
  ein_encrypted     BYTEA,                                               -- CHANGED: encrypted at rest (was plain-text `ein`)
  ein_last4         TEXT CHECK (ein_last4 IS NULL OR length(ein_last4) <= 4),  -- NEW: for display "XX-XXX1234"
  state_id          TEXT,
  registered_agent  TEXT,
  principal_address JSONB,
  mailing_address   JSONB,
  fiscal_year_end   INTEGER DEFAULT 12 CHECK (fiscal_year_end BETWEEN 1 AND 12),  -- ADDED: CHECK constraint
  default_currency  TEXT NOT NULL DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK (was currency_code enum)
  parent_entity_id  UUID REFERENCES entities(id),
  settings          JSONB DEFAULT '{}',
  version           INTEGER NOT NULL DEFAULT 1,                          -- NEW: optimistic locking
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  created_by        UUID REFERENCES users(id),
  updated_by        UUID REFERENCES users(id),
  deleted_at        TIMESTAMPTZ
);

-- PARTIAL unique index — allows reusing names after soft delete
CREATE UNIQUE INDEX idx_entities_unique_name ON entities(organization_id, name) WHERE deleted_at IS NULL;

CREATE INDEX idx_entities_org ON entities(organization_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_parent ON entities(parent_entity_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_type ON entities(organization_id, entity_type) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_status ON entities(organization_id, status) WHERE deleted_at IS NULL;
```

### entity_memberships
```sql
CREATE TABLE entity_memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            entity_role NOT NULL DEFAULT 'viewer',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (entity_id, user_id)
);

CREATE INDEX idx_entity_members_entity ON entity_memberships(entity_id);
CREATE INDEX idx_entity_members_user ON entity_memberships(user_id);
CREATE INDEX idx_entity_members_org ON entity_memberships(organization_id);
```

---

## Accounting Tables

### accounts (Chart of Accounts)
```sql
CREATE TABLE accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  account_number  TEXT NOT NULL,
  name            TEXT NOT NULL,
  account_type    account_type NOT NULL,
  sub_type        account_sub_type,                                      -- NEW: financial statement sub-classification
  parent_id       UUID REFERENCES accounts(id),
  is_header       BOOLEAN DEFAULT FALSE,
  is_system       BOOLEAN DEFAULT FALSE,
  is_contra       BOOLEAN DEFAULT FALSE,                                 -- NEW: contra accounts (e.g. accumulated depreciation)
  normal_balance  TEXT CHECK (normal_balance IN ('debit', 'credit')),    -- NEW: derived from account_type, stored for convenience
  currency        TEXT DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK
  description     TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);

-- PARTIAL unique index — allows reusing account numbers after soft delete
CREATE UNIQUE INDEX idx_accounts_unique_number ON accounts(entity_id, account_number) WHERE deleted_at IS NULL;

CREATE INDEX idx_accounts_entity ON accounts(organization_id, entity_id);
CREATE INDEX idx_accounts_type ON accounts(entity_id, account_type);
CREATE INDEX idx_accounts_parent ON accounts(parent_id);
```

### fiscal_periods
```sql
CREATE TABLE fiscal_periods (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  name            TEXT NOT NULL,
  start_date      DATE NOT NULL,
  end_date        DATE NOT NULL,
  status          period_status DEFAULT 'open',
  closed_at       TIMESTAMPTZ,
  closed_by       UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (entity_id, start_date, end_date)
);

CREATE INDEX idx_fiscal_periods_entity ON fiscal_periods(organization_id, entity_id);
CREATE INDEX idx_fiscal_periods_dates ON fiscal_periods(entity_id, start_date, end_date);
```

### journal_entries
```sql
CREATE TABLE journal_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  fiscal_period_id UUID NOT NULL REFERENCES fiscal_periods(id),
  entry_number    SERIAL,
  entry_date      DATE NOT NULL,
  description     TEXT NOT NULL,
  status          journal_status DEFAULT 'draft',
  reference       TEXT,
  is_adjusting    BOOLEAN DEFAULT FALSE,
  is_closing      BOOLEAN DEFAULT FALSE,
  source_type     TEXT,
  source_id       UUID,
  version         INTEGER NOT NULL DEFAULT 1,                            -- NEW: optimistic locking
  posted_at       TIMESTAMPTZ,
  posted_by       UUID REFERENCES users(id),
  voided_at       TIMESTAMPTZ,
  voided_by       UUID REFERENCES users(id),
  void_reason     TEXT,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_journal_entries_entity ON journal_entries(organization_id, entity_id);
CREATE INDEX idx_journal_entries_period ON journal_entries(fiscal_period_id);
CREATE INDEX idx_journal_entries_date ON journal_entries(entity_id, entry_date);
CREATE INDEX idx_journal_entries_status ON journal_entries(entity_id, status);
```

### journal_lines
```sql
CREATE TABLE journal_lines (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES organizations(id),
  journal_entry_id  UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id        UUID NOT NULL REFERENCES accounts(id),
  debit             NUMERIC(19,4) DEFAULT 0,
  credit            NUMERIC(19,4) DEFAULT 0,
  currency          TEXT DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK
  exchange_rate     NUMERIC(12,6) DEFAULT 1.000000,
  base_debit        NUMERIC(19,4) DEFAULT 0,
  base_credit       NUMERIC(19,4) DEFAULT 0,
  description       TEXT,
  line_order        INTEGER NOT NULL,
  created_at        TIMESTAMPTZ DEFAULT NOW(),

  CONSTRAINT chk_debit_or_credit CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  )
);

CREATE INDEX idx_journal_lines_entry ON journal_lines(journal_entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines(account_id);
CREATE INDEX idx_journal_lines_org ON journal_lines(organization_id);
```

### journal_entry_attachments

Links journal entries to supporting documents (receipts, invoices, memos).

```sql
CREATE TABLE journal_entry_attachments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id  UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  document_id       UUID NOT NULL REFERENCES documents(id),
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  created_by        UUID REFERENCES users(id),
  UNIQUE (journal_entry_id, document_id)
);
```

### recurring_journal_templates

Defines templates for auto-generating journal entries on a schedule (e.g., monthly depreciation,
rent accruals, loan payments).

```sql
CREATE TABLE recurring_journal_templates (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  name            TEXT NOT NULL,
  description     TEXT,
  frequency       TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','quarterly','annually')),
  next_run_date   DATE NOT NULL,
  last_run_date   DATE,
  is_active       BOOLEAN DEFAULT TRUE,
  template_lines  JSONB NOT NULL,   -- Array of {account_id, debit, credit, description}
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);
```

### consolidated_account_mappings

Maps entity-level accounts to consolidated (parent/org-level) accounts for multi-entity
consolidated financial reporting and elimination entries.

```sql
CREATE TABLE consolidated_account_mappings (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID NOT NULL REFERENCES organizations(id),
  entity_account_id       UUID NOT NULL REFERENCES accounts(id),
  consolidated_account_id UUID NOT NULL REFERENCES accounts(id),
  created_at              TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (entity_account_id)
);
```

### intercompany_transactions
```sql
CREATE TABLE intercompany_transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES organizations(id),
  from_entity_id      UUID NOT NULL REFERENCES entities(id),
  to_entity_id        UUID NOT NULL REFERENCES entities(id),
  from_journal_id     UUID REFERENCES journal_entries(id),
  to_journal_id       UUID REFERENCES journal_entries(id),
  amount              NUMERIC(19,4) NOT NULL,
  currency            TEXT DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK
  description         TEXT NOT NULL,
  transaction_date    DATE NOT NULL,
  is_eliminated       BOOLEAN DEFAULT FALSE,
  eliminated_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW(),
  created_by          UUID REFERENCES users(id),
  deleted_at          TIMESTAMPTZ,

  CONSTRAINT chk_different_entities CHECK (from_entity_id != to_entity_id)
);

CREATE INDEX idx_interco_org ON intercompany_transactions(organization_id);
CREATE INDEX idx_interco_from ON intercompany_transactions(from_entity_id);
CREATE INDEX idx_interco_to ON intercompany_transactions(to_entity_id);
```

---

## Compliance & Document Tables

### documents
```sql
CREATE TABLE documents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  title           TEXT NOT NULL,
  description     TEXT,
  category        TEXT NOT NULL,
  status          document_status DEFAULT 'active',
  file_key        TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  file_size       BIGINT NOT NULL,
  mime_type       TEXT NOT NULL,
  version         INTEGER DEFAULT 1,
  parent_id       UUID REFERENCES documents(id),
  tags            TEXT[] DEFAULT '{}',
  metadata        JSONB DEFAULT '{}',
  expires_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_documents_entity ON documents(organization_id, entity_id);
CREATE INDEX idx_documents_category ON documents(entity_id, category);
CREATE INDEX idx_documents_tags ON documents USING GIN(tags);
CREATE INDEX idx_documents_status ON documents(entity_id, status);
```

### compliance_filings
```sql
CREATE TABLE compliance_filings (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  filing_type     TEXT NOT NULL,
  jurisdiction    TEXT NOT NULL,
  authority       TEXT NOT NULL,
  status          filing_status DEFAULT 'upcoming',
  due_date        DATE NOT NULL,
  filed_date      DATE,
  period_start    DATE,
  period_end      DATE,
  document_id     UUID REFERENCES documents(id),
  notes           TEXT,
  reminder_days   INTEGER[] DEFAULT '{30, 14, 7, 1}',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_filings_entity ON compliance_filings(organization_id, entity_id);
CREATE INDEX idx_filings_due ON compliance_filings(entity_id, due_date);
CREATE INDEX idx_filings_status ON compliance_filings(entity_id, status);
```

---

## HR & People Tables

### departments

Structured department hierarchy replacing free-text `department` on `people`. Supports
cost-center accounting via optional link to a GL account.

```sql
CREATE TABLE departments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  entity_id             UUID NOT NULL REFERENCES entities(id),
  name                  TEXT NOT NULL,
  code                  TEXT,
  parent_id             UUID REFERENCES departments(id),
  cost_center_account_id UUID REFERENCES accounts(id),
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW(),
  deleted_at            TIMESTAMPTZ
);

-- PARTIAL unique index — allows reusing department names after soft delete
CREATE UNIQUE INDEX idx_departments_unique_name ON departments(entity_id, name) WHERE deleted_at IS NULL;
```

### people
```sql
CREATE TABLE people (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  user_id         UUID REFERENCES users(id),
  first_name      TEXT NOT NULL,
  last_name       TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT,
  title           TEXT,
  department_id   UUID REFERENCES departments(id),                       -- CHANGED: was free-text `department TEXT`
  status          employee_status DEFAULT 'active',
  hire_date       DATE NOT NULL,
  termination_date DATE,
  manager_id      UUID REFERENCES people(id),
  employment_type employment_type DEFAULT 'full_time',                   -- CHANGED: was free-text TEXT, now enum
  compensation    JSONB,
  address         JSONB,
  emergency_contact JSONB,
  version         INTEGER NOT NULL DEFAULT 1,                            -- NEW: optimistic locking
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_people_entity ON people(organization_id, entity_id);
CREATE INDEX idx_people_manager ON people(manager_id);
CREATE INDEX idx_people_status ON people(entity_id, status);
CREATE INDEX idx_people_email ON people(organization_id, email);
CREATE INDEX idx_people_department ON people(department_id);
```

### compensation_history

Tracks salary/compensation changes over time with approval chain. Provides an auditable record
separate from the JSONB `compensation` field on `people`.

```sql
CREATE TABLE compensation_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  person_id       UUID NOT NULL REFERENCES people(id),
  effective_date  DATE NOT NULL,
  salary          NUMERIC(19,4),
  pay_frequency   pay_frequency NOT NULL DEFAULT 'semi_monthly',
  change_reason   TEXT,
  approved_by     UUID REFERENCES users(id),
  created_at      TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Banking Tables

### bank_accounts
```sql
CREATE TABLE bank_accounts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),
  account_name    TEXT NOT NULL,
  institution     TEXT NOT NULL,
  account_type    TEXT NOT NULL,
  account_number_last4 TEXT,
  routing_number  TEXT,
  currency        TEXT DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK
  current_balance NUMERIC(19,4) DEFAULT 0,
  plaid_item_id   TEXT,
  plaid_account_id TEXT,
  gl_account_id   UUID REFERENCES accounts(id),
  is_active       BOOLEAN DEFAULT TRUE,
  last_synced_at  TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  created_by      UUID REFERENCES users(id),
  updated_by      UUID REFERENCES users(id),                             -- NEW: track who last modified
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_bank_accounts_entity ON bank_accounts(organization_id, entity_id);
CREATE INDEX idx_bank_accounts_plaid ON bank_accounts(plaid_item_id);
```

### bank_transactions
```sql
CREATE TABLE bank_transactions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID NOT NULL REFERENCES entities(id),                 -- NEW: direct entity scoping (avoids JOINs through bank_accounts)
  bank_account_id UUID NOT NULL REFERENCES bank_accounts(id),
  transaction_type transaction_type NOT NULL,
  amount          NUMERIC(19,4) NOT NULL,
  description     TEXT NOT NULL,
  transaction_date DATE NOT NULL,
  posted_date     DATE,
  category        TEXT,
  plaid_transaction_id TEXT UNIQUE,
  is_reconciled   BOOLEAN DEFAULT FALSE,
  reconciled_at   TIMESTAMPTZ,
  journal_entry_id UUID REFERENCES journal_entries(id),
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_bank_tx_account ON bank_transactions(bank_account_id);
CREATE INDEX idx_bank_tx_date ON bank_transactions(bank_account_id, transaction_date);
CREATE INDEX idx_bank_tx_reconciled ON bank_transactions(bank_account_id, is_reconciled);
CREATE INDEX idx_bank_tx_org ON bank_transactions(organization_id);
CREATE INDEX idx_bank_tx_entity ON bank_transactions(entity_id);
```

### bank_reconciliations

Tracks the reconciliation process for each bank statement period — matching bank statement
balances against the GL.

```sql
CREATE TABLE bank_reconciliations (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES organizations(id),
  bank_account_id   UUID NOT NULL REFERENCES bank_accounts(id),
  statement_date    DATE NOT NULL,
  statement_balance NUMERIC(19,4) NOT NULL,
  reconciled_balance NUMERIC(19,4),
  status            reconciliation_status DEFAULT 'in_progress',
  notes             TEXT,
  completed_by      UUID REFERENCES users(id),
  completed_at      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  created_by        UUID REFERENCES users(id),
  deleted_at        TIMESTAMPTZ
);
```

---

## System Tables

### audit_log

**Append-only / immutable.** No `updated_at`, no `deleted_at`. The RLS policy permits INSERT only.

```sql
CREATE TABLE audit_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  entity_id       UUID REFERENCES entities(id),
  user_id         UUID REFERENCES users(id),
  impersonated_by UUID REFERENCES users(id),                            -- NEW: track admin impersonation
  action          TEXT NOT NULL,
  resource_type   TEXT NOT NULL,
  resource_id     UUID,
  changes         JSONB,
  ip_address      INET,
  user_agent      TEXT,
  request_id      TEXT,                                                  -- NEW: correlation ID for request tracing
  created_at      TIMESTAMPTZ DEFAULT NOW()
  -- NOTE: No updated_at, no deleted_at — audit log is IMMUTABLE
);

CREATE INDEX idx_audit_org ON audit_log(organization_id);
CREATE INDEX idx_audit_entity ON audit_log(organization_id, entity_id);
CREATE INDEX idx_audit_user ON audit_log(user_id);
CREATE INDEX idx_audit_resource ON audit_log(resource_type, resource_id);
-- BRIN index for efficient time-range queries on large audit tables (much smaller than B-tree)
CREATE INDEX idx_audit_created_brin ON audit_log USING BRIN(created_at);
CREATE INDEX idx_audit_request ON audit_log(request_id);
```

### notifications
```sql
CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  entity_id       UUID REFERENCES entities(id),
  title           TEXT NOT NULL,
  body            TEXT NOT NULL,
  type            TEXT NOT NULL,
  is_read         BOOLEAN DEFAULT FALSE,
  action_url      TEXT,
  metadata        JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  read_at         TIMESTAMPTZ
);

CREATE INDEX idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX idx_notifications_org ON notifications(organization_id);
CREATE INDEX idx_notifications_created_brin ON notifications USING BRIN(created_at);
```

### notification_preferences

Per-user routing preferences for each notification type. Controls whether notifications
are delivered in-app, via email, both, or suppressed entirely.

```sql
CREATE TABLE notification_preferences (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,       -- e.g. 'filing_overdue', 'journal_posted', 'reconciliation_completed'
  channel           notification_channel NOT NULL DEFAULT 'both',
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, notification_type)
);
```

### idempotency_keys

Prevents duplicate financial operations (double-posting, duplicate payments) by caching
responses keyed on a client-generated idempotency token. Entries auto-expire after 24 hours.

```sql
CREATE TABLE idempotency_keys (
  key             TEXT PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  user_id         UUID NOT NULL REFERENCES users(id),
  endpoint        TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body   JSONB NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  expires_at      TIMESTAMPTZ DEFAULT NOW() + INTERVAL '24 hours'
);

CREATE INDEX idx_idempotency_expires ON idempotency_keys(expires_at);
```

---

## Key Constraints & Triggers

### Utility Functions

```sql
-- Auto-update updated_at on any row modification
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Applied to ALL tables with updated_at via individual triggers:
CREATE TRIGGER trg_update_timestamp
  BEFORE UPDATE ON entities
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
-- (repeated for organizations, users, org_memberships, entity_memberships,
--  accounts, fiscal_periods, journal_entries, documents, compliance_filings,
--  people, bank_accounts, bank_transactions, bank_reconciliations, departments,
--  recurring_journal_templates, plan_limits, notification_preferences)
```

### Journal Balance Validation

Enforces the fundamental accounting equation: total debits must equal total credits before
a journal entry can be posted. Also requires a minimum of 2 lines and auto-sets `posted_at`.

```sql
CREATE OR REPLACE FUNCTION validate_journal_balance()
RETURNS TRIGGER AS $$
DECLARE
  total_debits  NUMERIC(19,4);
  total_credits NUMERIC(19,4);
BEGIN
  -- Only validate when status changes to 'posted'
  IF NEW.status = 'posted' AND (OLD.status IS NULL OR OLD.status != 'posted') THEN
    SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0)
    INTO total_debits, total_credits
    FROM journal_lines
    WHERE journal_entry_id = NEW.id;

    IF total_debits != total_credits THEN
      RAISE EXCEPTION 'Journal entry % is unbalanced: debits=% credits=%',
        NEW.id, total_debits, total_credits;
    END IF;

    -- Must have at least 2 lines
    IF (SELECT COUNT(*) FROM journal_lines WHERE journal_entry_id = NEW.id) < 2 THEN
      RAISE EXCEPTION 'Journal entry % must have at least 2 lines', NEW.id;
    END IF;

    -- Set posted_at timestamp
    NEW.posted_at = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger binding
CREATE TRIGGER trg_validate_journal_balance
  BEFORE UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION validate_journal_balance();
```

### Fiscal Period Guard

Prevents journal entry creation or modification in closed/locked fiscal periods.

```sql
CREATE OR REPLACE FUNCTION check_fiscal_period_open()
RETURNS TRIGGER AS $$
DECLARE
  period_stat period_status;
BEGIN
  SELECT status INTO period_stat
  FROM fiscal_periods
  WHERE id = NEW.fiscal_period_id;

  IF period_stat IN ('closed', 'locked') THEN
    RAISE EXCEPTION 'Cannot create/modify journal entries in a % fiscal period', period_stat;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger binding
CREATE TRIGGER trg_check_fiscal_period
  BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION check_fiscal_period_open();
```

### Health Check

Lightweight function for monitoring/readiness probes.

```sql
CREATE OR REPLACE FUNCTION health_check()
RETURNS TABLE(status TEXT, db_time TIMESTAMPTZ, db_version TEXT) AS $$
BEGIN
  RETURN QUERY SELECT 'ok'::TEXT, NOW(), version();
END;
$$ LANGUAGE plpgsql;
```

### Row-Level Security (RLS)

RLS is enabled on **all** tenant-scoped tables to enforce organization isolation at the database
level. The application sets `app.current_org_id` and `app.current_user_id` on each connection/transaction.

```sql
-- Enable RLS on all tenant-scoped tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE entity_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE compliance_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE people ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE intercompany_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE compensation_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE recurring_journal_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE consolidated_account_mappings ENABLE ROW LEVEL SECURITY;

-- Organization-level isolation policies
CREATE POLICY org_isolation ON organizations
  USING (id = current_setting('app.current_org_id', true)::UUID);

CREATE POLICY entity_org_isolation ON entities
  USING (organization_id = current_setting('app.current_org_id', true)::UUID);

CREATE POLICY entity_members_org_isolation ON entity_memberships
  USING (organization_id = current_setting('app.current_org_id', true)::UUID);

CREATE POLICY org_members_org_isolation ON org_memberships
  USING (organization_id = current_setting('app.current_org_id', true)::UUID);

CREATE POLICY audit_org_isolation ON audit_log
  USING (organization_id = current_setting('app.current_org_id', true)::UUID);

-- CRITICAL: Audit log is INSERT-only — no updates or deletes allowed
CREATE POLICY audit_log_insert_only ON audit_log
  FOR INSERT WITH CHECK (true);

CREATE POLICY notifications_user_isolation ON notifications
  USING (user_id = current_setting('app.current_user_id', true)::UUID);

-- (Additional org_isolation policies follow the same pattern for:
--  accounts, journal_entries, journal_lines, fiscal_periods, documents,
--  compliance_filings, people, bank_accounts, bank_transactions,
--  bank_reconciliations, intercompany_transactions, departments,
--  compensation_history, recurring_journal_templates, consolidated_account_mappings)
```

### Partial Unique Indexes

All unique constraints on tables with soft deletes (`deleted_at`) use **partial indexes** with
`WHERE deleted_at IS NULL`. This allows soft-deleted records to coexist with active records that
share the same logical key. Applied to:

- `entities(organization_id, name)`
- `accounts(entity_id, account_number)`
- `departments(entity_id, name)`
- (And any future tables with soft-delete + unique business keys)

---

## Migration File Index

| #   | File                              | Description                                    |
|-----|-----------------------------------|------------------------------------------------|
| 001 | `001_initial_schema.sql`          | Extensions, enums, utility functions, supported_currencies, plan_limits, organizations, users, memberships, audit_log, notifications, notification_preferences, idempotency_keys, RLS policies |
| 002 | `002_entities.sql`                | Entities (with EIN encryption, optimistic locking), entity_memberships |
| 003 | `003_accounting.sql`              | Accounts (with sub_type, is_contra, normal_balance), fiscal_periods, journal_entries (with version), journal_lines |
| 004 | `004_compliance_documents.sql`    | Documents, compliance_filings, filing_types     |
| 005 | `005_hr_people.sql`              | Departments, people (with department_id FK, employment_type enum, version), compensation_history |
| 006 | `006_banking.sql`                | Bank accounts (with updated_by), bank transactions (with entity_id), bank_reconciliations |
| 007 | `007_intercompany.sql`           | Intercompany transactions                       |
| 008 | `008_system.sql`                 | Additional triggers, RLS policies for all tables |
| 009 | `009_recurring_journals.sql`     | Recurring journal templates, journal_entry_attachments |
| 010 | `010_consolidated_reporting.sql` | Consolidated account mappings for multi-entity reporting |
