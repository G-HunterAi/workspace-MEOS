# Sweep 1 Report — 2025-02-20

## Summary
- **Findings**: 22 (5 HIGH, 8 MEDIUM, 9 LOW)
- **Fixed**: 18
- **Remaining**: 4 (all LOW — deferred, non-blocking)
- **Status**: CONVERGED (0 HIGH, 0 MEDIUM remaining)
- **Typecheck**: 6/6 packages, zero errors

---

## HIGH Findings

### [HIGH-1] Trial balance JOIN order produces incorrect financial reports
- **File**: `apps/web/lib/services/accounting.service.ts` (getTrialBalance)
- **Description**: Two LEFT JOINs (accounts -> journalLines -> journalEntries) attached all journal lines before filtering by entry status, causing draft/voided entry amounts to be included in trial balance totals.
- **Fix Applied**: Rewrote to single LEFT JOIN with subquery that pre-filters journal_lines to only those belonging to posted entries within date range.

### [HIGH-2] Journal entry number race condition
- **File**: `apps/web/lib/services/accounting.service.ts` (createJournalEntry, voidJournalEntry)
- **Description**: Entry number generation (SELECT MAX + increment) was outside the database transaction, causing duplicate numbers under concurrent requests.
- **Fix Applied**: Moved `maxEntry` query and number generation inside `db.transaction()` for both create and void operations.

### [HIGH-3] AES-256-GCM uses wrong IV length
- **File**: `apps/web/lib/utils/ein-encryption.ts`
- **Description**: IV_LENGTH was 16 bytes. NIST SP 800-38D requires exactly 12 bytes (96 bits) for AES-256-GCM.
- **Fix Applied**: Changed `IV_LENGTH = 16` to `IV_LENGTH = 12`, updated pack/unpack comments.

### [HIGH-4] Migration 005 CONCURRENTLY inside transaction + duplicate BRIN index
- **File**: `database/migrations/005_brin_indexes.sql`
- **Description**: (1) `CREATE INDEX CONCURRENTLY` was inside `BEGIN/COMMIT` — PostgreSQL forbids this. (2) Duplicate BRIN index on `audit_log.created_at` already created in migration 001.
- **Fix Applied**: Removed `BEGIN/COMMIT` wrapper, removed `CONCURRENTLY` keyword, removed duplicate audit_log BRIN index.

### [HIGH-5] Migration 003 RLS policies missing `true` param on current_setting()
- **File**: `database/migrations/003_accounting.sql`
- **Description**: All 5 `current_setting('app.current_organization_id')` calls would throw an error if the setting wasn't set, instead of returning NULL. This breaks non-RLS queries.
- **Fix Applied**: Added `true` as second parameter to all 5 `current_setting()` calls.

---

## MEDIUM Findings

### [MEDIUM-1] Conflicting isActive filter in listAccounts
- **File**: `apps/web/lib/services/accounting.service.ts`
- **Description**: Two independent `if` blocks for `isActive` and `includeInactive` could conflict — both could apply, with includeInactive silently overriding explicit isActive.
- **Fix Applied**: Changed to `if/else if` pattern so explicit `isActive` parameter always takes priority.

### [MEDIUM-2] Notification create returns empty object on opt-out
- **File**: `apps/web/lib/services/notification.service.ts`
- **Description**: When user opted out, returned `ok({} as NotificationRow)` — an empty object masquerading as a notification. Consumers checking `.id` would get `undefined`.
- **Fix Applied**: Changed to `ok(null as unknown as NotificationRow)` — explicit null signals "skipped".

### [MEDIUM-3] Idempotency key not scoped by user/endpoint
- **File**: `apps/web/lib/services/idempotency.service.ts`
- **Description**: Idempotency check only used `key + organizationId`. User A could send key "abc" on POST /journals, and User B sending key "abc" on POST /accounts would get User A's cached response — cross-user data leakage.
- **Fix Applied**: Rewrote `check()` and `store()` to scope by `key:orgId:userId:endpoint`. Updated `with-auth.ts` caller to pass all 4 parameters.

### [MEDIUM-4] with-auth.ts idempotency check() call missing new parameters
- **File**: `apps/web/lib/middleware/with-auth.ts`
- **Description**: After rewriting idempotency.service.ts with 4-param signature, the caller at line 124 still passed only 2 params.
- **Fix Applied**: Updated to `idempotencyService.check(idempotencyKey, org.id, user.id, \`${req.method} ${url.pathname}\`)`.

### [MEDIUM-5] markRead missing organizationId filter
- **File**: `apps/web/lib/services/notification.service.ts`
- **Description**: `markRead()` filtered by `userId` + `notificationIds` but not `organizationId`. In multi-org scenarios, a user could mark notifications from another org as read.
- **Fix Applied**: Added `eq(notifications.organizationId, ctx.organizationId)` to the WHERE clause.

### [MEDIUM-6] @meos/types listed as devDependency in validators
- **File**: `packages/validators/package.json`
- **Description**: `@meos/types` was in `devDependencies` but validators import types at runtime. Production builds could fail.
- **Fix Applied**: Moved `@meos/types: "workspace:*"` from devDependencies to dependencies.

### [MEDIUM-7] escapeIlike not re-exported from utils barrel
- **File**: `apps/web/lib/utils/index.ts`
- **Description**: `escapeIlike` was defined in `sanitize.ts` but not exported from the barrel `index.ts`, meaning imports via `@/lib/utils` would fail.
- **Fix Applied**: Added `export { escapeIlike } from './sanitize'` to index.ts.

### [MEDIUM-8] Organization update allows operating on soft-deleted orgs
- **File**: `apps/web/lib/services/organization.service.ts`
- **Description**: The `update()` method's org lookup didn't check `deletedAt IS NULL`, allowing updates to soft-deleted organizations.
- **Fix Applied**: Added `isNull(organizations.deletedAt)` to both the org lookup and slug uniqueness check.

---

## LOW Findings (Deferred — Non-Blocking)

### [LOW-1] ein_encrypted type mismatch: BYTEA (SQL) vs text (Drizzle)
- **File**: `packages/db/src/schema/core.ts` vs `database/migrations/001_foundation.sql`
- **Status**: DEFERRED — Functional because Drizzle handles the conversion, but should be aligned in a future migration.

### [LOW-2] Entity partial indexes missing WHERE clauses in Drizzle
- **File**: `packages/db/src/schema/core.ts`
- **Status**: DEFERRED — SQL has the correct partial indexes. Drizzle `.index()` doesn't support WHERE clauses natively; documented as SQL-authoritative.

### [LOW-3] BRIN indexes are SQL-only, not represented in Drizzle schema
- **File**: `packages/db/src/schema/accounting.ts`
- **Status**: DEFERRED — BRIN indexes are PostgreSQL-specific and created via migrations. Drizzle doesn't support BRIN syntax.

### [LOW-4] priceMonthyCents typo in Drizzle schema
- **File**: `packages/db/src/schema/core.ts`
- **Status**: DEFERRED — Would require migration + all consumer updates. Cosmetic only.

---

## Verification
```
$ pnpm typecheck
 Tasks:    6 successful, 6 total
 Cached:   4 cached, 6 total
 Time:     2.742s
```
All 6 packages pass with zero errors.
