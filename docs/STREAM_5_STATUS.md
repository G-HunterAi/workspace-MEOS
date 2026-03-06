# STREAM_5_STATUS.md — Banking & Transactions

> Updated by Terminal 5 at the end of each work block.

---

## Current Week: 1

### Completed
- [ ] *(nothing yet — waiting for S1 auth + S2 chart of accounts)*

### Blocked
- S1 must deliver auth middleware and DB connection before protected routes work
- S2 Chart of Accounts schema needed for GL account linking (can start without, wire up later)
- **BUT**: Pre-auth work below can proceed immediately

### Next — Pre-Auth (Days 1-3, no S1 dependency)
- [ ] Define Drizzle schema for `bank_accounts`, `bank_transactions`, `reconciliations`, `categorization_rules` in `packages/db/src/schema/banking.ts`
- [ ] Create Zod validators in `packages/validators/src/banking.ts`:
  - `createBankAccountSchema`, `updateBankAccountSchema`
  - `transactionFilterSchema`, `bulkCategorizeSchema`
  - `reconciliationSchema`
- [ ] Create Zod validators in `packages/validators/src/transactions.ts`:
  - `createTransactionSchema`, `updateTransactionSchema`
  - `categorizationRuleSchema`
- [ ] Write Plaid client utility skeleton:
  - Link token generation function signature
  - Public token exchange function signature
  - Transaction sync function signature
  - Uses env vars only, no auth dependency
- [ ] Write unit tests for all validators
- [ ] Create SQL migration `006_banking.sql`
- [ ] Create service stubs: `banking.service.ts`, `plaid.service.ts`, `reconciliation.service.ts`

### Next — Post-Auth (Days 3-5, after S1 delivers)
- [ ] Implement Bank account CRUD service + API with entity scoping
- [ ] Implement Manual transaction entry API
- [ ] Wire up GL account linking (depends on S2's accounts schema being on main)
- [ ] Wire up audit logging on banking mutations

### Providing to Other Streams This Week
- Bank account schema — S6 needs this for cash balance widgets
- Transaction schema — S6 needs this for recent activity feed
- Bank account count — S6 dashboard widget

### Needs From Other Streams
- S1: Auth middleware, DB connection, EntityContext type, audit service
- S2: Chart of Accounts API (for GL account linking — can stub initially)

---

## Log

| Date | Summary |
|------|---------|
| *(start)* | Waiting for S1 Week 1 completion — starting pre-auth work |
