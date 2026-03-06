-- 006_audit_fixes.sql: Critical bug fixes discovered during codebase audit
-- Depends on: 001_initial_schema.sql, 003_accounting.sql, 004_fiscal_period_version.sql
-- Description: Fix RLS naming consistency, attach trigger functions, add missing RLS,
--   add CHECK constraints, fix idempotency_keys PK for org scoping

BEGIN;

-- =============================================================================
-- 1. FIX RLS SETTING NAME MISMATCH
--    001 uses 'app.current_org_id' but 003 uses 'app.current_organization_id'
--    Standardize to 'app.current_organization_id' everywhere by replacing
--    the 001 policies that use the old name.
-- =============================================================================

-- Drop old policies using 'app.current_org_id'
DROP POLICY IF EXISTS org_isolation ON organizations;
DROP POLICY IF EXISTS entity_org_isolation ON entities;
DROP POLICY IF EXISTS entity_members_org_isolation ON entity_memberships;
DROP POLICY IF EXISTS org_members_org_isolation ON org_memberships;
DROP POLICY IF EXISTS audit_org_isolation ON audit_log;

-- Recreate with consistent 'app.current_organization_id'
CREATE POLICY org_isolation ON organizations
    USING (id = current_setting('app.current_organization_id', true)::UUID);

CREATE POLICY entity_org_isolation ON entities
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

CREATE POLICY entity_members_org_isolation ON entity_memberships
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

CREATE POLICY org_members_org_isolation ON org_memberships
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

CREATE POLICY audit_org_isolation ON audit_log
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

-- =============================================================================
-- 2. ADD MISSING RLS ON notification_preferences
-- =============================================================================

ALTER TABLE notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY notification_prefs_user_isolation ON notification_preferences
    USING (user_id = current_setting('app.current_user_id', true)::UUID);

-- =============================================================================
-- 3. ATTACH TRIGGER FUNCTIONS (defined in 001 but never bound to tables)
-- =============================================================================

-- validate_journal_balance: ensure debits=credits when posting
CREATE TRIGGER trg_validate_journal_balance
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW
    EXECUTE FUNCTION validate_journal_balance();

-- check_fiscal_period_open: prevent mutations in closed/locked periods
CREATE TRIGGER trg_check_fiscal_period_open
    BEFORE INSERT OR UPDATE ON journal_entries
    FOR EACH ROW
    EXECUTE FUNCTION check_fiscal_period_open();

-- =============================================================================
-- 4. ADD CHECK CONSTRAINTS on text columns that should be constrained
-- =============================================================================

-- normal_balance must be 'debit' or 'credit'
ALTER TABLE accounts
    ADD CONSTRAINT chk_accounts_normal_balance
    CHECK (normal_balance IN ('debit', 'credit'));

-- source must be one of the known values
ALTER TABLE journal_entries
    ADD CONSTRAINT chk_journal_entries_source
    CHECK (source IN ('manual', 'recurring', 'import', 'intercompany', 'system'));

-- =============================================================================
-- 5. FIX audit_log.ip_address: change from INET to TEXT
--    The Drizzle schema uses TEXT and it's more practical (supports proxied IPs,
--    comma-separated lists from X-Forwarded-For, etc.)
-- =============================================================================

ALTER TABLE audit_log ALTER COLUMN ip_address TYPE TEXT USING ip_address::TEXT;

-- =============================================================================
-- 6. ADD updated_by column to recurring_journal_templates (missing)
-- =============================================================================

ALTER TABLE recurring_journal_templates
    ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users(id);

-- =============================================================================
-- 7. FIX idempotency_keys: add organization_id to key uniqueness
--    Current PK is just (key), but idempotencyService.check() scopes by org.
--    Use onConflictDoNothing-safe composite unique constraint.
-- =============================================================================

-- Add unique constraint on (key, organization_id) so we can use
-- ON CONFLICT (key, organization_id) DO NOTHING in application code
CREATE UNIQUE INDEX IF NOT EXISTS idx_idempotency_key_org
    ON idempotency_keys (key, organization_id);

COMMIT;
