# DANGER_ZONES.md — Things That Will Ruin Your Week

> Mistakes that are easy to make, hard to detect, and expensive to fix.
> Read this before writing any code. Reread it every Monday.

---

## ☠️ SEVERITY: CRITICAL

These will cause data corruption, security breaches, or financial errors.

---

### 1. Missing Tenant Isolation on a Query

**The Bug:** A query that forgets `WHERE organization_id = ?` returns data from ALL organizations. User in Org A sees Org B's financial data.

**How It Happens:** Developer writes a quick query and forgets the tenant filter. Works perfectly in testing because there's only one org in the test database.

```typescript
// ❌ WRONG — returns ALL accounts across ALL organizations
const accounts = await db.select().from(accounts).where(eq(accounts.entityId, entityId));

// ✅ RIGHT — always filter by organizationId AND entityId
const accounts = await db.select().from(accounts).where(
  and(
    eq(accounts.organizationId, ctx.organizationId),
    eq(accounts.entityId, ctx.entityId),
    isNull(accounts.deletedAt)
  )
);
```

**Defense:**
- RLS policies at database level (DEC-008) catch this as a last resort
- Every service function takes `EntityContext` as its first parameter
- Tenant isolation tests in every stream's test suite (see TESTING.md)
- Code review checklist: "Does every query include organizationId?"

---

### 2. Money as Floats

**The Bug:** Financial calculations using JavaScript `Number` produce rounding errors. `0.1 + 0.2 = 0.30000000000000004`. Over thousands of transactions, cents disappear or appear out of nowhere. Trial balances don't balance. Auditors raise red flags.

**How It Happens:** Developer stores money as a number, does math in JavaScript, and the errors are too small to notice in manual testing.

```typescript
// ❌ WRONG — floats lose precision
const total = items.reduce((sum, item) => sum + item.amount, 0);
// 0.1 + 0.2 + 0.3 = 0.6000000000000001

// ❌ WRONG — integer cents break with exchange rates
const totalCents = Math.round(amount * 100);
// exchange rate 1.23456 × $100 = $123.456 → 12346 cents? 12345? Already lossy.

// ✅ RIGHT — NUMERIC(19,4) in database, string in API, Decimal.js in app
import Decimal from 'decimal.js';
const total = items.reduce(
  (sum, item) => sum.plus(new Decimal(item.amount)),
  new Decimal(0)
).toFixed(4);
```

**Defense:**
- Database columns are `NUMERIC(19,4)` — no exceptions (DEC-003)
- API transports money as strings: `"amount": "1250.5000"`
- Client-side math uses `Decimal.js`
- Aggregations (SUM, AVG) happen in PostgreSQL, not JavaScript
- CI check: grep for `parseFloat` or `Number()` on any field named `amount`, `balance`, `debit`, `credit`, `total`, `price`

---

### 3. Unbalanced Journal Entries Getting Posted

**The Bug:** A journal entry where debits ≠ credits gets posted to the ledger. The general ledger is now permanently unbalanced. Every financial statement downstream is wrong.

**How It Happens:** The validation check runs before all lines are added, or a race condition allows posting while lines are still being updated.

```typescript
// ❌ WRONG — validate in application code only
async function postEntry(entryId: string) {
  const lines = await getLines(entryId);
  const totalDebits = lines.reduce((s, l) => s + l.debit, 0);  // Also: float math!
  const totalCredits = lines.reduce((s, l) => s + l.credit, 0);
  if (totalDebits !== totalCredits) throw new Error('Unbalanced');
  await updateStatus(entryId, 'posted');
}

// ✅ RIGHT — database trigger enforces balance at the moment of posting
// See migration: validate_journal_balance() trigger
// Application code also validates, but the DB trigger is the safety net
async function postEntry(ctx: EntityContext, entryId: string) {
  // Application-level check (fast feedback)
  const balance = await db.execute(sql`
    SELECT
      COALESCE(SUM(debit), 0) as total_debits,
      COALESCE(SUM(credit), 0) as total_credits
    FROM journal_lines
    WHERE journal_entry_id = ${entryId}
  `);

  if (balance.total_debits !== balance.total_credits) {
    return { success: false, error: AppError.validation('Journal entry is unbalanced') };
  }

  // DB trigger also validates — belt AND suspenders
  await db.update(journalEntries)
    .set({ status: 'posted', postedAt: new Date(), postedBy: ctx.userId })
    .where(eq(journalEntries.id, entryId));
}
```

**Defense:**
- Database trigger `validate_journal_balance()` — cannot be bypassed
- `journal_lines` CHECK constraint: each line is debit XOR credit, never both
- Application-level validation gives fast feedback before hitting the trigger
- All money math in SQL (`SUM` over `NUMERIC`), not JavaScript

---

### 4. Soft-Deleted Records Appearing in Aggregates

**The Bug:** A deleted account's balance is included in the trial balance. A terminated employee counts in headcount. A voided journal entry affects financial statements.

**How It Happens:** Aggregate query forgets `WHERE deleted_at IS NULL`.

```sql
-- ❌ WRONG — includes deleted accounts in total
SELECT account_type, SUM(balance) FROM accounts GROUP BY account_type;

-- ✅ RIGHT — always filter deleted records
SELECT account_type, SUM(balance)
FROM accounts
WHERE deleted_at IS NULL
GROUP BY account_type;
```

```typescript
// ❌ WRONG — headcount includes terminated employees still in DB
const count = await db.select({ count: count() }).from(people)
  .where(eq(people.entityId, ctx.entityId));

// ✅ RIGHT
const count = await db.select({ count: count() }).from(people)
  .where(and(
    eq(people.organizationId, ctx.organizationId),
    eq(people.entityId, ctx.entityId),
    isNull(people.deletedAt)
  ));
```

**Defense:**
- Base query helper that always includes `isNull(table.deletedAt)`
- See Pattern #1 in PATTERNS.md — every list query starts with the three mandatory conditions
- Test for this: seed a record, soft-delete it, verify it doesn't appear in list/aggregate

---

### 5. Intercompany Eliminations Double-Counted

**The Bug:** An intercompany transaction is eliminated in the consolidated report but the elimination entry itself gets counted, resulting in the consolidated P&L being off by 2x the intercompany amount.

**How It Happens:** The consolidation query includes both the original intercompany journals AND the elimination journals, or the elimination is applied twice because the `is_eliminated` flag isn't checked.

```typescript
// ❌ WRONG — fetches all journals including elimination entries
const consolidatedRevenue = await db.execute(sql`
  SELECT SUM(jl.credit) FROM journal_lines jl
  JOIN journal_entries je ON jl.journal_entry_id = je.id
  WHERE je.organization_id = ${orgId}
    AND jl.account_id IN (SELECT id FROM accounts WHERE account_type = 'revenue')
`);

// ✅ RIGHT — exclude elimination entries OR include them carefully
const consolidatedRevenue = await db.execute(sql`
  SELECT SUM(jl.credit) FROM journal_lines jl
  JOIN journal_entries je ON jl.journal_entry_id = je.id
  WHERE je.organization_id = ${orgId}
    AND je.status = 'posted'
    AND je.deleted_at IS NULL
    AND jl.account_id IN (SELECT id FROM accounts WHERE account_type = 'revenue')
    -- Exclude intercompany transactions that have been eliminated
    AND je.id NOT IN (
      SELECT from_journal_id FROM intercompany_transactions
      WHERE is_eliminated = true AND organization_id = ${orgId}
      UNION
      SELECT to_journal_id FROM intercompany_transactions
      WHERE is_eliminated = true AND organization_id = ${orgId}
    )
`);
// Then add back the elimination entries as adjustments
```

**Defense:**
- Consolidation is a multi-step process: Sum all entities → Identify intercompany → Eliminate → Net result
- `intercompany_transactions.is_eliminated` flag prevents double-processing
- Reconciliation check: Sum of entity-level P&Ls minus eliminations MUST equal consolidated P&L
- Test with known values: Entity A sells $1000 to Entity B → consolidated revenue should be $0 for that transaction

---

## ⚠️ SEVERITY: HIGH

These will cause subtle bugs, poor performance, or maintenance nightmares.

---

### 6. N+1 Queries on Dashboard Widgets

**The Bug:** Dashboard loads 6 widgets, each making 3 queries, some of those queries loading related records one-by-one. Page takes 8 seconds to load.

**How It Happens:** Each widget independently fetches its data without coordination.

```typescript
// ❌ WRONG — N+1 in a widget
const entities = await getEntities(ctx);
for (const entity of entities) {
  const balance = await getEntityBalance(entity.id);  // N queries!
  const headcount = await getHeadcount(entity.id);    // Another N queries!
}

// ✅ RIGHT — batch queries
const entities = await getEntities(ctx);
const entityIds = entities.map(e => e.id);

const [balances, headcounts] = await Promise.all([
  db.execute(sql`
    SELECT entity_id, SUM(current_balance) as total
    FROM bank_accounts
    WHERE entity_id = ANY(${entityIds}) AND deleted_at IS NULL
    GROUP BY entity_id
  `),
  db.execute(sql`
    SELECT entity_id, COUNT(*) as count
    FROM people
    WHERE entity_id = ANY(${entityIds}) AND status = 'active' AND deleted_at IS NULL
    GROUP BY entity_id
  `),
]);
```

**Defense:**
- Dashboard controller makes ONE request that aggregates all widget data
- Use `Promise.all` for independent queries
- Use `ANY(array)` instead of loops
- Redis cache for expensive aggregates (5-minute TTL)

---

### 7. Entity Context Not Set on API Route

**The Bug:** An API route is created without `withEntityContext` middleware. It runs with no entity scoping, potentially returning or modifying data across all entities.

**How It Happens:** Developer copies a route template and forgets to wrap the handler.

```typescript
// ❌ WRONG — naked handler, no auth, no entity scoping
export async function GET(req: NextRequest) {
  const accounts = await db.select().from(accounts);
  return NextResponse.json(accounts);  // ALL accounts, ALL entities, ALL orgs
}

// ✅ RIGHT — full middleware chain
export const GET = withEntityContext(
  withRateLimit(async (req: NextRequest, ctx: EntityContext) => {
    const { data, total } = await accountService.list(ctx, filters);
    return NextResponse.json<ApiResponse>({ data, error: null, meta: { ... } });
  }),
  { permissions: ['accounts:read'] }
);
```

**Defense:**
- Use `/gen-api-route` command — it always includes middleware
- CI check: scan `app/api/` for exported functions not wrapped in `withEntityContext`
- Code review: every `route.ts` file must use the middleware pattern
- Integration test: call route without auth token → expect 401

---

### 8. Unique Constraints Conflicting with Soft Deletes

**The Bug:** User deletes account #1000, then tries to create a new account #1000 — fails because the unique constraint on `(entity_id, account_number)` includes the soft-deleted record.

**How It Happens:** Standard `UNIQUE` constraint doesn't account for `deleted_at`.

```sql
-- ❌ WRONG — soft-deleted records block new records with same unique fields
ALTER TABLE accounts ADD CONSTRAINT uq_accounts_number UNIQUE (entity_id, account_number);

-- ✅ RIGHT — partial unique index that only applies to non-deleted records
CREATE UNIQUE INDEX uq_accounts_number_active
  ON accounts (entity_id, account_number)
  WHERE deleted_at IS NULL;
```

**Defense:**
- Every unique constraint must be a partial index with `WHERE deleted_at IS NULL`
- Test for this: create record, soft-delete it, create new record with same unique fields — must succeed

---

### 9. Period Close Not Blocking New Entries

**The Bug:** Accountant closes fiscal period for Q1, but journal entries with Q1 dates can still be created and posted. Financial statements for the "closed" period keep changing.

**How It Happens:** Journal entry creation doesn't check the fiscal period status.

```typescript
// ❌ WRONG — no period check
async function postJournalEntry(ctx: EntityContext, entryId: string) {
  // Just posts it, regardless of period status
  await db.update(journalEntries).set({ status: 'posted' }).where(eq(journalEntries.id, entryId));
}

// ✅ RIGHT — verify period is open before posting
async function postJournalEntry(ctx: EntityContext, entryId: string) {
  const entry = await getEntry(entryId);
  const period = await db.select().from(fiscalPeriods).where(
    and(
      eq(fiscalPeriods.entityId, ctx.entityId),
      lte(fiscalPeriods.startDate, entry.entryDate),
      gte(fiscalPeriods.endDate, entry.entryDate),
    )
  ).limit(1);

  if (period[0]?.status === 'closed' || period[0]?.status === 'locked') {
    return {
      success: false,
      error: AppError.conflict(`Cannot post to closed period: ${period[0].name}`),
    };
  }

  // Proceed with posting...
}
```

**Defense:**
- Period status check on every journal entry creation AND posting
- `locked` is harder than `closed` — `closed` can be reopened by admin, `locked` cannot
- Test: close period, attempt to post entry with date in that period → expect rejection

---

### 10. Webhook Replay / Duplicate Processing

**The Bug:** Clerk sends a webhook, your handler creates a user. Network glitch causes Clerk to retry. Handler creates a duplicate user. Now you have two user records for the same person.

**How It Happens:** Webhook handler doesn't check for existing records before inserting.

```typescript
// ❌ WRONG — blindly inserts on every webhook
async function handleUserCreated(data: ClerkWebhookPayload) {
  await db.insert(users).values({
    clerkUserId: data.id,
    email: data.email,
    fullName: data.fullName,
  });
}

// ✅ RIGHT — upsert (insert or update)
async function handleUserCreated(data: ClerkWebhookPayload) {
  await db.insert(users)
    .values({
      clerkUserId: data.id,
      email: data.email,
      fullName: data.fullName,
    })
    .onConflictDoUpdate({
      target: users.clerkUserId,
      set: {
        email: data.email,
        fullName: data.fullName,
        updatedAt: new Date(),
      },
    });
}
```

**Defense:**
- All webhook handlers use `ON CONFLICT DO UPDATE` (upsert)
- Verify webhook signature before processing
- Return 200 even if processing fails (prevents infinite retries) — log the error
- Unique constraints on external IDs (`clerk_user_id`, `plaid_transaction_id`, etc.)

---

## 💡 SEVERITY: MEDIUM

These will cause confusion, inconsistency, or technical debt.

---

### 11. Client-Side Data Fetching Instead of Server Components

Fetching data in `useEffect` when the page could be a Server Component adds loading
spinners, layout shift, and waterfall requests. Use Server Components for initial data
loads. Reserve TanStack Query for mutations and optimistic updates only.

### 12. Inconsistent Error Response Shapes

If one route returns `{ error: "Not found" }` and another returns `{ error: { code: "NOT_FOUND", message: "Not found" } }`, the client has to handle both. Always use the `ApiResponse` envelope. Always.

### 13. Forgetting `updatedBy` on Updates

Every update must set `updatedBy: ctx.userId`. This is the audit trail. If you forget it, you can't track who made a change. Caught in code review, but easier to just always include it.

### 14. Hardcoded Entity IDs or Org IDs in Tests

Tests that use hardcoded UUIDs break when seed data changes. Always use the `seedFullContext()` helper and reference IDs from the returned objects.

### 15. Direct Database Imports Across Stream Boundaries

If S5 imports `journalService` directly from S2's service file, you've created a tight coupling. Use API calls between streams (Pattern #9 in PATTERNS.md).

---

### 16. No Database Transaction on Multi-Record Mutations

**Severity:** CRITICAL

**What happens:** Creating a journal entry header succeeds but inserting lines fails. You now have a headerless journal entry in the database — a corrupt record.

**Where it occurs:** Any service that creates parent + child records: journal entries + lines, payroll runs + items, bank reconciliations + matched items, entities + default accounts.

**Prevention:**
- ALWAYS wrap multi-record mutations in `db.transaction()`
- Pattern #13 in PATTERNS.md shows the exact code
- Never make external API calls inside a transaction (holds DB connection open)

```typescript
// WRONG:
const entry = await db.insert(journalEntries).values({...}).returning();
const lines = await db.insert(journalLines).values([...]); // If this fails, orphan entry exists

// RIGHT:
await db.transaction(async (tx) => {
  const entry = await tx.insert(journalEntries).values({...}).returning();
  const lines = await tx.insert(journalLines).values([...]); // Both succeed or both roll back
});
```

---

### 17. Silent Overwrites from Concurrent Edits

**Severity:** HIGH

**What happens:** User A reads entity version 1. User B reads entity version 1. User B saves changes (now version 2). User A saves changes — silently overwriting User B's changes with no warning.

**Where it occurs:** Any PATCH endpoint on tables with concurrent editing: entities, accounts, journal_entries (draft), people, documents, compliance_filings.

**Prevention:**
- Add `version INTEGER NOT NULL DEFAULT 1` to all concurrently-edited tables
- PATCH requests must include `version` in the request body
- UPDATE WHERE clause includes `AND version = expectedVersion`
- Return 409 Conflict if 0 rows updated (version mismatch)
- Client invalidates cache and refetches on 409

---

### 18. Duplicate Financial Operations from Network Retries

**Severity:** CRITICAL

**What happens:** User clicks "Post Journal Entry." Network timeout. User clicks again. Two identical journal entries are posted. The ledger is now double-counted.

**Where it occurs:** Any financial mutation: journal entries, payments, intercompany transactions, bank reconciliation.

**Prevention:**
- Require `Idempotency-Key` header on all financial POST endpoints
- Cache key + response for 24 hours
- Return cached response on duplicate key
- See Pattern #15 in PATTERNS.md

---

### 19. EIN/Tax ID Stored in Plaintext

**Severity:** CRITICAL (Compliance)

**What happens:** Database breach exposes all entity Federal EIN numbers. This is sensitive tax identification data that can be used for identity fraud.

**Where it occurs:** `entities.ein` column if stored as plaintext TEXT.

**Prevention:**
- Store as `ein_encrypted BYTEA` using AES-256-GCM encryption
- Store `ein_last4 TEXT` for display purposes only
- Encryption key in environment variable `EIN_ENCRYPTION_KEY`
- Decrypt only when explicitly needed (admin view, filing submission)
- See Pattern #19 in PATTERNS.md

---

### 20. Missing req.json() Error Handling

**Severity:** MEDIUM

**What happens:** Client sends malformed JSON (truncated body, wrong content-type). `await req.json()` throws an unhandled exception. Server returns 500 Internal Server Error instead of 400 Bad Request.

**Where it occurs:** Every POST/PATCH API route handler.

**Prevention:**

```typescript
// WRONG:
const body = await req.json(); // Throws on malformed JSON

// RIGHT:
let body: unknown;
try {
  body = await req.json();
} catch {
  return NextResponse.json(
    { data: null, error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' }, meta: null },
    { status: 400 }
  );
}
```

---

### 21. Audit Log Mutations

**Severity:** CRITICAL

**What happens:** Someone (accidentally or maliciously) updates or deletes audit log entries. The audit trail — which may be legally required for SOX/IRS compliance — is now unreliable.

**Where it occurs:** `audit_log` table if UPDATE/DELETE is allowed.

**Prevention:**
- RLS policy: INSERT only, no UPDATE or DELETE
- `REVOKE UPDATE, DELETE ON audit_log FROM app_role`
- No `updated_at` or `deleted_at` columns on audit_log
- Application code: `auditService.log()` never throws — wrap in try/catch

---

### 22. Unvalidated JSONB Fields

**Severity:** MEDIUM

**What happens:** `settings JSONB`, `metadata JSONB`, `compensation JSONB`, `address JSONB` accept arbitrary JSON. Attacker stores XSS payload: `{"name": "<script>alert('xss')</script>"}`. When rendered in the UI without sanitization, XSS executes.

**Where it occurs:** Any JSONB column rendered in the UI.

**Prevention:**
- Define Zod schemas for ALL JSONB column structures
- Validate JSONB content on write (API validation layer)
- Sanitize JSONB values on read/display (React auto-escapes, but be careful with `dangerouslySetInnerHTML`)
- Never store HTML in JSONB — only plain text and structured data

---

### 23. Plaid Webhook Not Verified

**Severity:** HIGH

**What happens:** Attacker sends fake Plaid webhook to trigger unauthorized bank syncs, inject fake transactions, or trigger data extraction.

**Where it occurs:** `POST /api/v1/bank-accounts/plaid/webhook`

**Prevention:**
- Verify Plaid webhook signatures using the `plaid` client library
- Reject requests without valid signatures
- Log failed verification attempts for security monitoring
- Never process webhook data without signature verification
- Same applies to Clerk and Stripe webhooks

---

### 24. Missing CSRF Protection on API Routes

**Severity:** HIGH

**What happens:** Attacker crafts a page that makes POST requests to your API. If the user is logged in (has a session cookie), the request succeeds — creating journal entries, deleting records, or modifying data on behalf of the victim.

**Where it occurs:** All state-changing API routes (`POST`, `PATCH`, `DELETE`) that accept cookie-based auth.

**Prevention:**
- Validate `Origin` header matches `NEXT_PUBLIC_APP_URL` on all mutation requests
- Alternatively, require a CSRF token (Clerk's middleware helps with this)
- Next.js Server Actions have built-in CSRF protection, but Route Handlers DO NOT
- Add to middleware stack: `withCsrfProtection` after auth verification

---

### 25. No Connection Pooling Configuration

**Severity:** HIGH (Production)

**What happens:** Under load, each request opens a new database connection. PostgreSQL has a default limit of 100 connections. At 100 concurrent requests, new connections are refused and the app crashes.

**Where it occurs:** Drizzle ORM + node-postgres connection setup.

**Prevention:**
- Configure pool size: `new Pool({ max: 20, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 })`
- On Neon (serverless): use `@neondatabase/serverless` with WebSocket pooling
- Set `statement_timeout` to prevent runaway queries: `SET statement_timeout = '30s'`
- Monitor active connections: `SELECT count(*) FROM pg_stat_activity`

---

## Adding New Danger Zones

When you discover a new way the system can break:

1. Add it here with severity level
2. Include the ❌ WRONG and ✅ RIGHT code examples
3. Describe the defense (how to prevent it)
4. Add a corresponding test to the relevant test file
