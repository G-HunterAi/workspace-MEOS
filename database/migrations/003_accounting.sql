-- 003_accounting.sql: S2 Accounting Engine tables
-- Depends on: 001_initial_schema.sql (enums: account_type, account_sub_type, journal_status, period_status)
-- Depends on: 001_initial_schema.sql (function: update_updated_at)
-- Depends on: 001_initial_schema.sql (tables: organizations, entities, users)

BEGIN;

-- =============================================================================
-- 1. ACCOUNTS (Chart of Accounts)
-- =============================================================================

CREATE TABLE accounts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_id         UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    code              TEXT NOT NULL,
    name              TEXT NOT NULL,
    description       TEXT,
    account_type      account_type NOT NULL,
    account_sub_type  account_sub_type NOT NULL,
    parent_account_id UUID REFERENCES accounts(id),
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    is_system_account BOOLEAN NOT NULL DEFAULT FALSE,
    currency          TEXT NOT NULL DEFAULT 'USD',
    normal_balance    TEXT NOT NULL DEFAULT 'debit',
    tags              TEXT[] DEFAULT '{}',
    metadata          JSONB DEFAULT '{}',
    version           INTEGER NOT NULL DEFAULT 1,
    created_at        TIMESTAMPTZ DEFAULT NOW(),
    updated_at        TIMESTAMPTZ DEFAULT NOW(),
    created_by        UUID REFERENCES users(id),
    updated_by        UUID REFERENCES users(id),
    deleted_at        TIMESTAMPTZ
);

-- Accounts indexes
CREATE UNIQUE INDEX idx_accounts_unique_code ON accounts (entity_id, code) WHERE deleted_at IS NULL;
CREATE INDEX idx_accounts_org ON accounts (organization_id);
CREATE INDEX idx_accounts_entity ON accounts (entity_id);
CREATE INDEX idx_accounts_type ON accounts (entity_id, account_type);
CREATE INDEX idx_accounts_parent ON accounts (parent_account_id);

-- =============================================================================
-- 2. FISCAL PERIODS
-- =============================================================================

CREATE TABLE fiscal_periods (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    start_date      TEXT NOT NULL,
    end_date        TEXT NOT NULL,
    status          period_status NOT NULL DEFAULT 'open',
    closed_at       TIMESTAMPTZ,
    closed_by       UUID REFERENCES users(id),
    metadata        JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    created_by      UUID REFERENCES users(id),
    updated_by      UUID REFERENCES users(id),

    CONSTRAINT chk_fiscal_period_dates CHECK (start_date < end_date)
);

-- Fiscal periods indexes
CREATE UNIQUE INDEX idx_fiscal_periods_unique ON fiscal_periods (entity_id, start_date, end_date);
CREATE INDEX idx_fiscal_periods_entity ON fiscal_periods (entity_id);
CREATE INDEX idx_fiscal_periods_status ON fiscal_periods (entity_id, status);

-- =============================================================================
-- 3. JOURNAL ENTRIES
-- =============================================================================

CREATE TABLE journal_entries (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id  UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_id        UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    fiscal_period_id UUID NOT NULL REFERENCES fiscal_periods(id),
    entry_number     TEXT,
    date             TEXT NOT NULL,
    description      TEXT NOT NULL,
    memo             TEXT,
    status           journal_status NOT NULL DEFAULT 'draft',
    source           TEXT DEFAULT 'manual',
    reference_number TEXT,
    currency         TEXT NOT NULL DEFAULT 'USD',
    exchange_rate    NUMERIC(19,8) DEFAULT 1.00000000,
    reversal_of      UUID,
    attachments      JSONB DEFAULT '[]',
    metadata         JSONB DEFAULT '{}',
    posted_at        TIMESTAMPTZ,
    posted_by        UUID REFERENCES users(id),
    voided_at        TIMESTAMPTZ,
    voided_by        UUID REFERENCES users(id),
    void_reason      TEXT,
    version          INTEGER NOT NULL DEFAULT 1,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    updated_at       TIMESTAMPTZ DEFAULT NOW(),
    created_by       UUID REFERENCES users(id),
    updated_by       UUID REFERENCES users(id),
    deleted_at       TIMESTAMPTZ
);

-- Journal entries indexes
CREATE UNIQUE INDEX idx_journal_entries_number ON journal_entries (entity_id, entry_number) WHERE deleted_at IS NULL;
CREATE INDEX idx_journal_entries_org ON journal_entries (organization_id);
CREATE INDEX idx_journal_entries_entity ON journal_entries (entity_id);
CREATE INDEX idx_journal_entries_period ON journal_entries (fiscal_period_id);
CREATE INDEX idx_journal_entries_status ON journal_entries (entity_id, status);
CREATE INDEX idx_journal_entries_date ON journal_entries (entity_id, date);
CREATE INDEX idx_journal_entries_source ON journal_entries (entity_id, source);

-- =============================================================================
-- 4. JOURNAL LINES
-- =============================================================================

CREATE TABLE journal_lines (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_entry_id     UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    account_id           UUID NOT NULL REFERENCES accounts(id),
    description          TEXT,
    debit                NUMERIC(19,4) NOT NULL DEFAULT 0.0000,
    credit               NUMERIC(19,4) NOT NULL DEFAULT 0.0000,
    currency             TEXT NOT NULL DEFAULT 'USD',
    exchange_rate        NUMERIC(19,8) DEFAULT 1.00000000,
    base_currency_debit  NUMERIC(19,4),
    base_currency_credit NUMERIC(19,4),
    line_order           INTEGER NOT NULL DEFAULT 0,
    metadata             JSONB DEFAULT '{}',
    created_at           TIMESTAMPTZ DEFAULT NOW(),

    CONSTRAINT chk_journal_lines_non_negative CHECK (debit >= 0 AND credit >= 0),
    CONSTRAINT chk_journal_lines_single_side CHECK (NOT (debit > 0 AND credit > 0))
);

-- Journal lines indexes
CREATE INDEX idx_journal_lines_entry ON journal_lines (journal_entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines (account_id);

-- =============================================================================
-- 5. RECURRING JOURNAL TEMPLATES
-- =============================================================================

CREATE TABLE recurring_journal_templates (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    entity_id       UUID NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    description     TEXT,
    frequency       TEXT NOT NULL,
    day_of_month    INTEGER,
    next_run_date   TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    template_lines  JSONB NOT NULL DEFAULT '[]',
    metadata        JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    created_by      UUID REFERENCES users(id),
    deleted_at      TIMESTAMPTZ
);

-- Recurring journal templates indexes
CREATE INDEX idx_recurring_templates_entity ON recurring_journal_templates (entity_id);

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

-- accounts
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY accounts_org_isolation ON accounts
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

-- fiscal_periods
ALTER TABLE fiscal_periods ENABLE ROW LEVEL SECURITY;
CREATE POLICY fiscal_periods_org_isolation ON fiscal_periods
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

-- journal_entries
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY journal_entries_org_isolation ON journal_entries
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

-- journal_lines (no organization_id; isolate via parent journal_entry)
ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY journal_lines_org_isolation ON journal_lines
    USING (
        journal_entry_id IN (
            SELECT id FROM journal_entries
            WHERE organization_id = current_setting('app.current_organization_id', true)::UUID
        )
    );

-- recurring_journal_templates
ALTER TABLE recurring_journal_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY recurring_journal_templates_org_isolation ON recurring_journal_templates
    USING (organization_id = current_setting('app.current_organization_id', true)::UUID);

-- =============================================================================
-- TRIGGERS (updated_at)
-- Assumes update_updated_at() function exists from 001_initial_schema.sql
-- =============================================================================

CREATE TRIGGER set_updated_at_accounts
    BEFORE UPDATE ON accounts
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER set_updated_at_fiscal_periods
    BEFORE UPDATE ON fiscal_periods
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER set_updated_at_journal_entries
    BEFORE UPDATE ON journal_entries
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER set_updated_at_recurring_journal_templates
    BEFORE UPDATE ON recurring_journal_templates
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

COMMIT;
