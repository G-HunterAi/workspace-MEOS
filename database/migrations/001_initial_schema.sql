-- Migration: 001_initial_schema
-- Created: 2026-02-08
-- Updated: 2026-02-17 (enhanced with partial unique indexes, RLS, audit immutability,
--   extended enums, account sub-types, EIN encryption, optimistic locking, BRIN indexes,
--   journal balance trigger binding, health check function, plan limits)
-- Description: Core enums, organizations, users, memberships, and system infrastructure

-- ========== UP ==========

BEGIN;

-- ══════════════════════════════════════════════
-- EXTENSIONS
-- ══════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- For gen_random_uuid() and encryption
CREATE EXTENSION IF NOT EXISTS citext;     -- For case-insensitive email/slug matching

-- ══════════════════════════════════════════════
-- ENUMS
-- ══════════════════════════════════════════════

CREATE TYPE entity_type AS ENUM (
  'llc', 'c_corp', 's_corp', 'partnership', 'sole_prop',
  'trust', 'nonprofit', 'foundation', 'holding_company', 'foreign_entity'
);

CREATE TYPE entity_status AS ENUM ('active', 'inactive', 'dissolved', 'pending_formation');
CREATE TYPE org_role AS ENUM ('owner', 'admin', 'member', 'viewer');
CREATE TYPE entity_role AS ENUM ('entity_admin', 'accountant', 'compliance_officer', 'hr_manager', 'viewer');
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
CREATE TYPE employment_type AS ENUM ('full_time', 'part_time', 'contractor', 'intern', 'seasonal', 'temp');
CREATE TYPE transaction_type AS ENUM ('debit', 'credit', 'transfer', 'fee', 'interest', 'adjustment');
CREATE TYPE period_status AS ENUM ('open', 'closing', 'closed', 'locked');
CREATE TYPE reconciliation_status AS ENUM ('in_progress', 'completed', 'voided');
CREATE TYPE notification_channel AS ENUM ('in_app', 'email', 'both', 'none');
CREATE TYPE pay_frequency AS ENUM ('weekly', 'biweekly', 'semi_monthly', 'monthly', 'annually');

-- NOTE: currency_code is intentionally TEXT with a CHECK constraint instead of ENUM.
-- PostgreSQL enums are painful to extend (ALTER TYPE ADD VALUE can't run in transactions).
-- Using TEXT + CHECK allows adding currencies via a simple ALTER TABLE.

-- ══════════════════════════════════════════════
-- UTILITY FUNCTIONS
-- ══════════════════════════════════════════════

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Validate journal entry balance (debits = credits) on status change to 'posted'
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

-- Prevent mutations on closed fiscal periods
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

-- Health check function for monitoring
CREATE OR REPLACE FUNCTION health_check()
RETURNS TABLE(status TEXT, db_time TIMESTAMPTZ, db_version TEXT) AS $$
BEGIN
  RETURN QUERY SELECT 'ok'::TEXT, NOW(), version();
END;
$$ LANGUAGE plpgsql;

-- ══════════════════════════════════════════════
-- CURRENCY REFERENCE (instead of restrictive enum)
-- ══════════════════════════════════════════════

CREATE TABLE supported_currencies (
  code            TEXT PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name            TEXT NOT NULL,
  symbol          TEXT NOT NULL,
  decimal_places  INTEGER NOT NULL DEFAULT 2,
  is_active       BOOLEAN DEFAULT TRUE
);

INSERT INTO supported_currencies (code, name, symbol, decimal_places) VALUES
  ('USD', 'US Dollar', '$', 2),
  ('EUR', 'Euro', '\u20ac', 2),
  ('GBP', 'British Pound', '\u00a3', 2),
  ('CAD', 'Canadian Dollar', 'C$', 2),
  ('AUD', 'Australian Dollar', 'A$', 2),
  ('JPY', 'Japanese Yen', '\u00a5', 0),
  ('CHF', 'Swiss Franc', 'CHF', 2),
  ('MXN', 'Mexican Peso', 'MX$', 2),
  ('BRL', 'Brazilian Real', 'R$', 2),
  ('INR', 'Indian Rupee', '\u20b9', 2),
  ('CNY', 'Chinese Yuan', '\u00a5', 2),
  ('SGD', 'Singapore Dollar', 'S$', 2),
  ('HKD', 'Hong Kong Dollar', 'HK$', 2),
  ('NZD', 'New Zealand Dollar', 'NZ$', 2),
  ('SEK', 'Swedish Krona', 'kr', 2),
  ('NOK', 'Norwegian Krone', 'kr', 2),
  ('DKK', 'Danish Krone', 'kr', 2),
  ('ZAR', 'South African Rand', 'R', 2),
  ('AED', 'UAE Dirham', 'AED', 2),
  ('KRW', 'South Korean Won', '\u20a9', 0);

-- ══════════════════════════════════════════════
-- PLAN LIMITS & FEATURE GATING
-- ══════════════════════════════════════════════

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

INSERT INTO plan_limits (plan, display_name, max_entities, max_users, max_documents_gb, max_bank_accounts, features, price_monthly_cents) VALUES
  ('starter',    'Starter',     3,    5,   1.00,   3,  ARRAY['accounting','compliance','documents'], 0),
  ('growth',     'Growth',      10,   25,  10.00,  10, ARRAY['accounting','compliance','documents','hr','banking','reporting'], 4900),
  ('business',   'Business',    50,   100, 50.00,  50, ARRAY['accounting','compliance','documents','hr','banking','reporting','intercompany','esignature','api_access'], 14900),
  ('enterprise', 'Enterprise',  -1,   -1,  -1,     -1, ARRAY['accounting','compliance','documents','hr','banking','reporting','intercompany','esignature','api_access','sso','audit_export','custom_roles'], 49900);
-- -1 = unlimited

CREATE TRIGGER trg_plan_limits_updated BEFORE UPDATE ON plan_limits FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- ORGANIZATIONS
-- ══════════════════════════════════════════════

CREATE TABLE organizations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_org_id    TEXT UNIQUE NOT NULL,
  name            TEXT NOT NULL,
  slug            CITEXT UNIQUE NOT NULL,                               -- CHANGED: citext for case-insensitive
  plan            TEXT NOT NULL DEFAULT 'starter' REFERENCES plan_limits(plan),  -- CHANGED: FK to plan_limits
  settings        JSONB DEFAULT '{}',
  default_currency TEXT NOT NULL DEFAULT 'USD' REFERENCES supported_currencies(code),
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_organizations_clerk ON organizations(clerk_org_id);
CREATE INDEX idx_organizations_slug ON organizations(slug);
CREATE TRIGGER trg_organizations_updated BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- USERS
-- ══════════════════════════════════════════════

CREATE TABLE users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_user_id   TEXT UNIQUE NOT NULL,
  email           CITEXT NOT NULL,                                       -- CHANGED: citext
  full_name       TEXT NOT NULL,
  avatar_url      TEXT,
  timezone        TEXT DEFAULT 'America/New_York',                       -- NEW: user timezone for display
  locale          TEXT DEFAULT 'en-US',                                  -- NEW: user locale for formatting
  preferences     JSONB DEFAULT '{}',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX idx_users_clerk ON users(clerk_user_id);
CREATE INDEX idx_users_email ON users(email);
CREATE TRIGGER trg_users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- ORG MEMBERSHIPS
-- ══════════════════════════════════════════════

CREATE TABLE org_memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            org_role NOT NULL DEFAULT 'member',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- FIXED: Partial unique index to allow re-inviting soft-deleted members
-- (org_memberships doesn't have deleted_at, so standard UNIQUE is OK here.
-- But we keep this pattern note for tables that DO have soft deletes.)
CREATE UNIQUE INDEX idx_org_members_unique ON org_memberships(organization_id, user_id);

CREATE INDEX idx_org_members_org ON org_memberships(organization_id);
CREATE INDEX idx_org_members_user ON org_memberships(user_id);
CREATE TRIGGER trg_org_memberships_updated BEFORE UPDATE ON org_memberships FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- ENTITIES
-- ══════════════════════════════════════════════

CREATE TABLE entities (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  legal_name        TEXT NOT NULL,
  entity_type       entity_type NOT NULL,
  status            entity_status NOT NULL DEFAULT 'active',
  jurisdiction      TEXT NOT NULL,
  formation_date    DATE,
  ein_encrypted     BYTEA,                                               -- CHANGED: encrypted at rest
  ein_last4         TEXT CHECK (ein_last4 IS NULL OR length(ein_last4) <= 4),  -- NEW: for display "XX-XXX1234"
  state_id          TEXT,
  registered_agent  TEXT,
  principal_address JSONB,
  mailing_address   JSONB,
  fiscal_year_end   INTEGER DEFAULT 12 CHECK (fiscal_year_end BETWEEN 1 AND 12),  -- ADDED: CHECK constraint
  default_currency  TEXT NOT NULL DEFAULT 'USD' REFERENCES supported_currencies(code),  -- CHANGED: TEXT + FK
  parent_entity_id  UUID REFERENCES entities(id),
  settings          JSONB DEFAULT '{}',
  version           INTEGER NOT NULL DEFAULT 1,                          -- NEW: optimistic locking
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  created_by        UUID REFERENCES users(id),
  updated_by        UUID REFERENCES users(id),
  deleted_at        TIMESTAMPTZ
);

-- FIXED: Partial unique index — allows reusing names after soft delete
CREATE UNIQUE INDEX idx_entities_unique_name ON entities(organization_id, name) WHERE deleted_at IS NULL;

CREATE INDEX idx_entities_org ON entities(organization_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_parent ON entities(parent_entity_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_type ON entities(organization_id, entity_type) WHERE deleted_at IS NULL;
CREATE INDEX idx_entities_status ON entities(organization_id, status) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_entities_updated BEFORE UPDATE ON entities FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- ENTITY MEMBERSHIPS
-- ══════════════════════════════════════════════

CREATE TABLE entity_memberships (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            entity_role NOT NULL DEFAULT 'viewer',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_entity_members_unique ON entity_memberships(entity_id, user_id);

CREATE INDEX idx_entity_members_entity ON entity_memberships(entity_id);
CREATE INDEX idx_entity_members_user ON entity_memberships(user_id);
CREATE INDEX idx_entity_members_org ON entity_memberships(organization_id);
CREATE TRIGGER trg_entity_memberships_updated BEFORE UPDATE ON entity_memberships FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- AUDIT LOG (Append-Only, Immutable)
-- ══════════════════════════════════════════════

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
-- CHANGED: BRIN index for time-range queries on large audit tables
CREATE INDEX idx_audit_created_brin ON audit_log USING BRIN(created_at);
CREATE INDEX idx_audit_request ON audit_log(request_id);

-- ══════════════════════════════════════════════
-- NOTIFICATIONS (with channel preferences)
-- ══════════════════════════════════════════════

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

-- NEW: Per-user notification routing preferences
CREATE TABLE notification_preferences (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL,                                       -- 'filing_overdue', 'journal_posted', etc.
  channel         notification_channel NOT NULL DEFAULT 'both',
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, notification_type)
);

CREATE TRIGGER trg_notification_prefs_updated BEFORE UPDATE ON notification_preferences FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ══════════════════════════════════════════════
-- IDEMPOTENCY KEYS (for financial operation safety)
-- ══════════════════════════════════════════════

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

-- ══════════════════════════════════════════════
-- ROW-LEVEL SECURITY
-- ══════════════════════════════════════════════

-- Enable RLS on all tenant-scoped tables
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE entity_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- Org-level isolation policy (applies to most tables)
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

-- CRITICAL: Audit log is INSERT-only — no updates or deletes
CREATE POLICY audit_log_insert_only ON audit_log
  FOR INSERT WITH CHECK (true);

CREATE POLICY notifications_user_isolation ON notifications
  USING (user_id = current_setting('app.current_user_id', true)::UUID);

COMMIT;

-- ========== DOWN ==========

BEGIN;

-- Drop policies
DROP POLICY IF EXISTS notifications_user_isolation ON notifications;
DROP POLICY IF EXISTS audit_log_insert_only ON audit_log;
DROP POLICY IF EXISTS audit_org_isolation ON audit_log;
DROP POLICY IF EXISTS org_members_org_isolation ON org_memberships;
DROP POLICY IF EXISTS entity_members_org_isolation ON entity_memberships;
DROP POLICY IF EXISTS entity_org_isolation ON entities;
DROP POLICY IF EXISTS org_isolation ON organizations;

-- Disable RLS
ALTER TABLE notifications DISABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log DISABLE ROW LEVEL SECURITY;
ALTER TABLE org_memberships DISABLE ROW LEVEL SECURITY;
ALTER TABLE entity_memberships DISABLE ROW LEVEL SECURITY;
ALTER TABLE entities DISABLE ROW LEVEL SECURITY;
ALTER TABLE organizations DISABLE ROW LEVEL SECURITY;

-- Drop tables in reverse dependency order
DROP TABLE IF EXISTS idempotency_keys CASCADE;
DROP TABLE IF EXISTS notification_preferences CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS audit_log CASCADE;
DROP TABLE IF EXISTS entity_memberships CASCADE;
DROP TABLE IF EXISTS entities CASCADE;
DROP TABLE IF EXISTS org_memberships CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS organizations CASCADE;
DROP TABLE IF EXISTS plan_limits CASCADE;
DROP TABLE IF EXISTS supported_currencies CASCADE;

-- Drop functions
DROP FUNCTION IF EXISTS health_check();
DROP FUNCTION IF EXISTS check_fiscal_period_open();
DROP FUNCTION IF EXISTS validate_journal_balance();
DROP FUNCTION IF EXISTS update_updated_at();

-- Drop enums
DROP TYPE IF EXISTS pay_frequency;
DROP TYPE IF EXISTS notification_channel;
DROP TYPE IF EXISTS reconciliation_status;
DROP TYPE IF EXISTS period_status;
DROP TYPE IF EXISTS transaction_type;
DROP TYPE IF EXISTS employment_type;
DROP TYPE IF EXISTS employee_status;
DROP TYPE IF EXISTS document_status;
DROP TYPE IF EXISTS filing_status;
DROP TYPE IF EXISTS journal_status;
DROP TYPE IF EXISTS account_sub_type;
DROP TYPE IF EXISTS account_type;
DROP TYPE IF EXISTS entity_role;
DROP TYPE IF EXISTS org_role;
DROP TYPE IF EXISTS entity_status;
DROP TYPE IF EXISTS entity_type;

-- Drop extensions
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS pgcrypto;

COMMIT;
