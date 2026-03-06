-- 004_fiscal_period_version.sql: Add optimistic locking to fiscal_periods
BEGIN;
ALTER TABLE fiscal_periods ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
COMMIT;
