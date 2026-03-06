-- 005_brin_indexes.sql: BRIN indexes for time-series query performance
-- NOTE: Cannot use CONCURRENTLY inside a transaction block.
-- NOTE: audit_log already has idx_audit_created_brin from 001, so we skip it here.

CREATE INDEX IF NOT EXISTS idx_journal_entries_date_brin
  ON journal_entries USING brin (date);

CREATE INDEX IF NOT EXISTS idx_journal_lines_created_at_brin
  ON journal_lines USING brin (created_at);
