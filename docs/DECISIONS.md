# DECISIONS.md — Architectural Decision Records

> Every non-obvious decision gets recorded here with context and reasoning.
> Future you (and future Claude sessions) will thank present you.

---

## How to Use This File

When you make a decision that someone else might question or redo, add an entry.
Format:

```
### DEC-NNN: Short Title
**Date:** YYYY-MM-DD | **Stream:** S1-S6 | **Status:** Accepted / Superseded / Deprecated
**Context:** Why did this come up?
**Decision:** What we chose.
**Reasoning:** Why we chose it over alternatives.
**Consequences:** What this means for the rest of the system.
```

---

## Foundational Decisions

### DEC-001: Drizzle ORM Over Prisma
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Need an ORM that handles multi-tenant queries, complex joins for consolidation
reports, and raw SQL escape hatches for financial calculations.
**Decision:** Use Drizzle ORM.
**Reasoning:**
- Prisma's query engine adds a binary dependency and cold start penalty on Vercel
- Drizzle produces SQL that maps 1:1 to what you'd write by hand — critical for debugging
  double-entry accounting queries and intercompany eliminations
- Drizzle's `sql` template tag lets us drop to raw SQL for complex aggregations without
  abandoning type safety on simpler queries
- Schema-as-code in TypeScript means the Drizzle schema IS the documentation
- Prisma's migration system is opinionated in ways that conflict with our sequential
  numbered migration strategy
**Consequences:**
- We own our migration files (SQL, not Prisma's format)
- Developers need to understand SQL — Drizzle doesn't abstract it away like Prisma
- Relations are defined explicitly, not inferred

### DEC-002: Cookies for Entity Context, Not URL Params
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Every request needs to know which entity the user is operating within. Three
options: URL path (`/entities/:id/accounts`), query param (`?entity_id=xxx`), or
cookie/header (`x-entity-id`).
**Decision:** HTTP-only cookie `meos-entity-id` for browser, `x-entity-id` header for API.
**Reasoning:**
- URL path approach (`/entities/:id/...`) creates deeply nested routes that break Next.js
  parallel route patterns and make cross-entity pages (like intercompany) awkward — which
  entity ID goes in the URL when you're viewing a transaction between two entities?
- Query params get lost during navigation, pollute URLs, and complicate link sharing
- Cookie persists across navigation, works with server components (no client-side state
  needed to resolve entity), and the header fallback supports programmatic API access
- The entity switcher in the sidebar sets the cookie; middleware reads it on every request
**Consequences:**
- Entity context is "ambient" — you don't see it in the URL
- Deep links to entity-specific resources need the cookie set first (handled by a redirect
  middleware that checks entity access)
- Cross-entity views (intercompany, consolidation) explicitly accept multiple entity IDs
  as parameters rather than relying on the ambient context

### DEC-003: NUMERIC(19,4) for All Money, No Exceptions
**Date:** 2026-02-08 | **Stream:** S2 | **Status:** Accepted
**Context:** Financial calculations require exact decimal arithmetic.
**Decision:** All monetary columns are `NUMERIC(19,4)`. No floats. No integer-cents.
**Reasoning:**
- Floats have binary representation errors: `0.1 + 0.2 !== 0.3`. Unacceptable for accounting.
- Integer-cents (storing $10.50 as 1050) works for simple cases but fails with exchange
  rates, fractional share calculations, and multi-currency conversions that produce values
  like $10.5237
- NUMERIC(19,4) handles values up to 999,999,999,999,999.9999 — sufficient for any
  business scenario including large corporate consolidations
- 4 decimal places accommodate most currency subdivisions and intermediate calculation
  precision
**Consequences:**
- JavaScript `Number` can't represent all NUMERIC(19,4) values precisely — use string
  representation in API responses and `Decimal.js` or similar for client-side math
- Drizzle returns these as strings by default, which is correct behavior
- All financial aggregations (SUM, AVG) happen in PostgreSQL, not in application code

### DEC-004: Clerk for Auth Instead of NextAuth or Custom
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Need auth with organizations, role management, SSO readiness, and webhook sync.
**Decision:** Clerk.
**Reasoning:**
- Clerk has first-class Organizations support — maps directly to our multi-tenant model
- Built-in invitation flow, role management, and SSO/SAML for enterprise
- NextAuth requires building org management, invitation flows, and session management from
  scratch — weeks of work that Clerk handles out of the box
- Custom auth is a security liability for a financial platform
- Clerk's middleware pattern integrates cleanly with Next.js App Router
**Consequences:**
- User and org records in our DB are synced copies (via webhooks), not source of truth
- Clerk is the source of truth for authentication; our DB is source of truth for
  authorization (entity roles, permissions)
- Vendor dependency — if Clerk goes down, auth goes down. Acceptable trade-off for
  an MVP; can migrate to self-hosted solution post-product-market-fit

### DEC-005: Soft Deletes Everywhere, Hard Deletes Nowhere
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Financial and compliance data has legal retention requirements. Users will
accidentally delete things.
**Decision:** Every primary table has `deleted_at TIMESTAMPTZ`. No `DELETE` statements in
application code. All queries filter `WHERE deleted_at IS NULL` by default.
**Reasoning:**
- SOX compliance, IRS requirements, and general audit trail needs demand data retention
- Cascade deletes on financial records could destroy audit trails
- Soft deletes enable "undo" without backup restoration
- Drizzle can add a global filter helper to prevent forgetting the WHERE clause
**Consequences:**
- Every list query must include `deleted_at IS NULL` — build this into the base query
  helper so individual services can't forget it
- Unique constraints need to account for soft-deleted records (use partial unique indexes:
  `UNIQUE ... WHERE deleted_at IS NULL`)
- A background job should periodically archive truly old soft-deleted records to cold
  storage, but this is post-MVP

### DEC-006: Zod as Single Source of Truth for Validation
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Need validation on API input, form input, and type generation. Can't maintain
three separate definitions.
**Decision:** Zod schemas in `packages/validators/` are the single source. TypeScript types
are inferred from Zod. API routes validate with Zod. Client forms validate with the same
Zod schemas via React Hook Form's Zod resolver.
**Reasoning:**
- One schema, three uses: API validation, form validation, type inference
- Eliminates drift between what the API accepts and what the form sends
- Zod's `.partial()`, `.pick()`, `.omit()` make it easy to derive update schemas from
  create schemas
- Zod error messages are human-readable and can be displayed directly in forms
**Consequences:**
- `packages/validators/` is a shared package that both `apps/web` API routes and client
  components import
- Schema changes automatically propagate to both API and form validation
- Validators must not import from `apps/web` — dependency flows one direction only

### DEC-007: Server Components by Default, Client Components by Exception
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Next.js 15 App Router defaults to Server Components. Need a clear policy.
**Decision:** Everything is a Server Component unless it needs interactivity (event handlers,
useState, useEffect, browser APIs). Interactive components are extracted as small `'use
client'` islands embedded within server component pages.
**Reasoning:**
- Server Components eliminate client-side JavaScript for data display — critical for
  dashboards that render large tables of financial data
- Entity context resolution happens server-side (reading the cookie in middleware), so
  data fetching naturally belongs in Server Components
- Client Components should be leaf nodes: a date picker, a form, a dropdown — not entire
  pages
**Consequences:**
- Data fetching happens in Server Components or Route Handlers, never in Client Components
  via useEffect
- TanStack Query is used only for mutations and optimistic updates in Client Components,
  not for initial data fetching
- Component file naming makes boundaries clear: `entity-list.tsx` (server) vs
  `entity-form.tsx` (`'use client'` at top)

### DEC-008: PostgreSQL Row-Level Security for Defense in Depth
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Multi-tenant data isolation is the highest-stakes security requirement. A single
missed WHERE clause could leak financial data across organizations.
**Decision:** Enable RLS on all entity-scoped tables. Application sets
`app.current_org_id` on each connection. RLS policies enforce `organization_id` filtering
at the database level, independent of application queries.
**Reasoning:**
- Defense in depth: even if a service forgets `WHERE organization_id = ?`, RLS blocks the
  query from returning cross-tenant data
- RLS is PostgreSQL-native, no ORM plugin needed
- Drizzle's connection pooling can set session variables per request via `SET LOCAL`
**Consequences:**
- Every database connection must `SET LOCAL app.current_org_id = ?` before running queries
- This is handled in the database middleware, not in individual services
- RLS adds a small performance overhead — acceptable for security guarantees
- Superadmin queries (cross-org analytics) need a separate connection that bypasses RLS

### DEC-009: Turborepo Monorepo Over Separate Repos
**Date:** 2026-02-08 | **Stream:** S1 | **Status:** Accepted
**Context:** Shared code (types, validators, DB schema) needs to be accessible by the main
app and potentially future services.
**Decision:** Turborepo monorepo with `apps/web` and `packages/*`.
**Reasoning:**
- Shared packages (`types`, `validators`, `db`) change frequently during development —
  publishing to npm or using git submodules adds friction that kills velocity
- Turborepo's caching makes builds fast despite the monorepo overhead
- Single `pnpm install`, single `git` history, single CI pipeline
- If we add a mobile app or admin service later, they import the same packages
**Consequences:**
- All 6 streams work in the same repo — need clear ownership boundaries (see COORDINATION.md)
- CI runs the full pipeline; Turborepo's caching makes this fast but initial setup matters
- Package dependencies flow one direction: `apps/web` → `packages/*`, never the reverse

### DEC-010: Double-Entry Enforced at Database Level
**Date:** 2026-02-08 | **Stream:** S2 | **Status:** Accepted
**Context:** Accounting integrity is non-negotiable. Every journal entry must balance.
**Decision:** A trigger on `journal_entries` validates that `SUM(debit) = SUM(credit)` for
all lines before allowing a status change to 'posted'. Additionally, `journal_lines` has a
CHECK constraint ensuring each line is either a debit or credit, never both.
**Reasoning:**
- Application-level validation can be bypassed by direct DB access, migration scripts, or
  bugs in the service layer
- Database constraints are the last line of defense for financial integrity
- The trigger fires on UPDATE (when status changes to 'posted'), not on INSERT of draft
  entries — this allows work-in-progress entries that don't yet balance
**Consequences:**
- Draft journal entries can temporarily be unbalanced (work in progress)
- Posting an unbalanced entry throws a PostgreSQL exception — the service must catch this
  and return a meaningful error
- Void entries create reverse entries rather than deleting lines

### DEC-011: TEXT + FK for Currencies Instead of ENUM
**Date:** 2026-02-17 | **Stream:** S1 | **Status:** Accepted
**Context:** The original `currency_code` ENUM had only 7 currencies. Adding new currencies to a PostgreSQL ENUM requires `ALTER TYPE ... ADD VALUE` which cannot run inside a transaction — making it painful to manage in migrations.
**Decision:** Replace `currency_code` ENUM with a `supported_currencies` reference table. Currency columns are `TEXT REFERENCES supported_currencies(code)`.
**Reasoning:**
- Adding a new currency is a simple INSERT, not an ALTER TYPE
- Reference table holds metadata (name, symbol, decimal_places) — useful for formatting
- CHECK constraint `code ~ '^[A-Z]{3}$'` ensures ISO 4217 compliance
- No performance difference — TEXT FK with an index is as fast as ENUM for our query patterns
**Consequences:**
- Currency columns change from `currency_code` type to `TEXT` with FK constraint
- Drizzle schema needs updating to reference the new table
- Existing code referencing the enum type needs migration

### DEC-012: Account Sub-Types for Financial Statement Categorization
**Date:** 2026-02-17 | **Stream:** S2 | **Status:** Accepted
**Context:** The 5 top-level `account_type` values (asset, liability, equity, revenue, expense) are insufficient for generating proper financial statements. Balance sheets need to distinguish current vs. fixed assets, short-term vs. long-term liabilities. Income statements need operating vs. other revenue.
**Decision:** Add `account_sub_type` ENUM and `sub_type` column to `accounts` table. Sub-types are grouped under their parent account type.
**Reasoning:**
- Financial statements (P&L, Balance Sheet) need sub-type grouping for proper presentation
- GAAP/IFRS require current vs. non-current asset/liability classification
- Sub-types enable automatic section placement in generated reports
- Enum is acceptable here because sub-types change very rarely (unlike currencies)
**Consequences:**
- S2 must populate sub-types during account creation (with sensible defaults based on account_type)
- S6 report generation uses sub_type for section grouping
- Default CoA templates must include sub-types for every account

### DEC-013: Optimistic Locking via Version Column
**Date:** 2026-02-17 | **Stream:** S1 | **Status:** Accepted
**Context:** Multiple users may edit the same entity, account, or journal draft simultaneously. Without concurrency control, the last save wins silently — destroying the first user's changes with no warning.
**Decision:** Add `version INTEGER NOT NULL DEFAULT 1` to all concurrently-edited tables. PATCH requests must include `version`. UPDATE WHERE includes `version = expectedVersion`. Increment version on every update. Return 409 if version doesn't match.
**Reasoning:**
- Optimistic locking is low overhead — no database locks held during user editing
- Pessimistic locking (SELECT FOR UPDATE) is overkill for web UI edits with seconds-to-minutes between read and write
- Version check in the WHERE clause is atomic — no race condition between check and update
- 409 Conflict gives the client a clear signal to refresh and retry
**Consequences:**
- All update Zod schemas must include `version: z.number().int().min(1)`
- Client must track version from the last read and send it with every update
- TanStack Query `invalidateQueries` after 409 to refresh client data
- Apply to: entities, accounts, journal_entries (draft only), people, documents, compliance_filings

### DEC-014: EIN/Tax ID Encryption at Rest
**Date:** 2026-02-17 | **Stream:** S1 | **Status:** Accepted
**Context:** Federal Employer Identification Numbers (EINs) and state tax IDs are sensitive data. Storing them in plaintext means a database breach exposes all entity tax identifiers.
**Decision:** Store EINs as AES-256-GCM encrypted BYTEA (`ein_encrypted`) with a separate `ein_last4` TEXT column for display. Encryption key in environment variable.
**Reasoning:**
- AES-256-GCM provides authenticated encryption (prevents both reading and tampering)
- `ein_last4` enables UI display ("Entity ending in 1234") without decryption
- Application-level encryption (not pgcrypto) keeps the key out of database logs and query plans
- Single environment variable for key management — can be rotated with re-encryption
**Consequences:**
- EIN search requires either re-thinking (search by last4 + entity name) or encrypted index
- Decryption only happens in the entity service, never in generic query paths
- `EIN_ENCRYPTION_KEY` must be set before any entity with an EIN is created
- Key rotation requires a migration script to re-encrypt all values

### DEC-015: Idempotency Keys for Financial Operations
**Date:** 2026-02-17 | **Stream:** S1 | **Status:** Accepted
**Context:** Network retries, double-clicks, and flaky connections can cause duplicate financial transactions — creating double journal entries, duplicate payments, or duplicate intercompany transactions. These are extremely difficult to detect and reverse after the fact.
**Decision:** Support `Idempotency-Key` header on financial mutation endpoints. Store key + response in a database table with 24-hour TTL. Return cached response on duplicate key.
**Reasoning:**
- Industry standard for financial APIs (Stripe, Square, Plaid all use this pattern)
- Database-backed (not Redis) because idempotency for financial ops must survive cache eviction
- 24-hour TTL balances storage cost with practical retry windows
- Client generates UUID — server doesn't need to track client state
**Consequences:**
- `idempotency_keys` table added to schema with auto-expiry
- Background job cleans expired keys (or rely on DB partitioning)
- Required on: journal-entries POST, intercompany POST, payments POST, reconciliation POST
- Optional on: all other mutations (defense in depth)

### DEC-016: Indirect Method for Cash Flow Statement
**Date:** 2026-02-17 | **Stream:** S2 | **Status:** Accepted
**Context:** Cash flow statements can use direct method (list actual cash receipts/disbursements) or indirect method (start from net income, adjust for non-cash items). Need to pick one for initial implementation.
**Decision:** Indirect method.
**Reasoning:**
- Indirect method is the standard used by >95% of companies (FASB allows both but indirect dominates)
- Indirect method can be computed entirely from P&L + Balance Sheet changes — no additional data collection needed
- Direct method requires tagging every transaction as operating/investing/financing — significant schema and UI overhead
- Can add direct method support post-MVP if requested
**Consequences:**
- S2 must implement Balance Sheet delta calculations between periods
- S6 cash flow report starts with Net Income and adjusts for depreciation, working capital changes, etc.
- No additional transaction tagging needed in S5

---

## Decisions To Be Made

> Add items here when a decision is needed but hasn't been made yet.

- **DEC-TBD: Report PDF Generation** — Puppeteer (heavy, accurate) vs react-pdf (lighter, less flexible) vs server-side HTML-to-PDF. Needs evaluation in Week 6.
- **DEC-TBD: Realtime Updates** — Polling vs SSE vs WebSockets for dashboard live updates. Impacts infrastructure cost. Polling is simplest for MVP.
- **DEC-TBD: Background Jobs** — Inngest vs BullMQ vs Vercel Cron for scheduled reports, Plaid sync, compliance alerts, recurring journal execution, and idempotency key cleanup. Must decide by Week 4 when scheduled features begin.
- **DEC-TBD: Exchange Rate Provider** — Open Exchange Rates vs Fixer.io vs ECB free feed for multi-currency support. Need to evaluate rate limits, cost, and currency coverage. Must decide by Week 5.
- **DEC-TBD: Search Indexing Pipeline** — Synchronous (in request), async via background job, or database trigger + pg_notify. Affects search freshness vs. mutation latency. Must decide by Week 6.
- **DEC-TBD: Document OCR Provider** — Tesseract (self-hosted, free, lower accuracy) vs Google Document AI (cloud, paid, higher accuracy) vs AWS Textract. Must decide by Week 7.
