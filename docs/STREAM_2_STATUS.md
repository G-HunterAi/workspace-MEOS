# STREAM_2_STATUS.md — Accounting Engine

> Updated by Terminal 2 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — waiting for S1 auth middleware)*

### Blocked
- S1 must deliver auth middleware and DB connection before protected routes work
- **BUT**: Pre-auth work below can proceed immediately

### Next — Pre-Auth (Days 1-3, no S1 dependency)
- [ ] Define Drizzle schema for `accounts`, `journal_entries`, `journal_lines`, `fiscal_periods` in `packages/db/src/schema/accounting.ts`
- [ ] Create Zod validators in `packages/validators/src/accounting.ts`:
  - `createAccountSchema`, `updateAccountSchema`, `accountFilterSchema`
  - `createJournalEntrySchema`, `updateJournalEntrySchema`, `journalFilterSchema`
  - `fiscalPeriodSchema`
- [ ] Design default Chart of Accounts templates as JSON fixtures:
  - LLC template (standard accounts)
  - C-Corp template (retained earnings, paid-in capital)
  - S-Corp template (distribution accounts)
  - Nonprofit template (fund accounting, restricted/unrestricted)
- [ ] Write unit tests for all validators (no DB needed — pure Zod schema tests)
- [ ] Create SQL migration `003_accounting.sql`
- [ ] Define account sub-type mapping → financial statement line items
- [ ] Create service stub: `accounting.service.ts` with function signatures + TODO bodies

### Next — Post-Auth (Days 3-5, after S1 delivers)
- [ ] Implement Account CRUD service layer with entity scoping
- [ ] Implement Account CRUD API routes with `withEntityContext` + `withRateLimit`
- [ ] Hierarchical account tree query (recursive CTE or `ltree`)
- [ ] Account balance calculation utility
- [ ] Wire up audit logging on account mutations

### Providing to Other Streams This Week
- Chart of Accounts API — S5 needs this to link GL accounts to bank accounts
- Account types/schema — S6 needs this for financial dashboards
- Account sub-types — S6 needs for financial statement categorization

### Needs From Other Streams
- S1: Auth middleware, DB connection, EntityContext type, audit service

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Waiting for S1 Week 1 completion — starting pre-auth work |
