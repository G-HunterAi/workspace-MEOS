# Multi-Entity OS — Architecture

> Last updated: 2026-02-28

---

## Product Overview

Multi-Entity OS (MEOS) is a unified operating system for holding companies and serial entrepreneurs managing multiple business entities — LLCs, corporations, trusts, and nonprofits — from a single dashboard.

**Key design principles:**
- Every row in every table is scoped to `organization_id` + (where applicable) `entity_id`
- No entity can ever see or touch another entity's data
- Fail-safe defaults: soft deletes, optimistic locking, audit trail on every mutation
- Financial data treated as inviolable: NUMERIC(19,4) precision, balanced double-entry enforced at validator + service layer

---

## Monorepo Layout

```
multi-entity-os/
├── apps/
│   └── web/                    # Next.js 15 application
│       ├── app/
│       │   ├── (auth)/         # Clerk sign-in / sign-up pages
│       │   ├── (dashboard)/    # Protected dashboard UI
│       │   └── api/
│       │       ├── health/     # GET /api/health — public
│       │       ├── internal/   # Server-to-server (notifications)
│       │       └── v1/         # REST API (all protected)
│       └── lib/
│           ├── auth/           # Permission resolution
│           ├── middleware/     # withEntityContext, rate-limit, idempotency
│           ├── services/       # Business logic (7 services)
│           └── utils/          # Redis, cache, EIN encryption, sanitize
├── packages/
│   ├── config/                 # Shared constants (rate limits, cache TTLs, etc.)
│   ├── db/                     # Drizzle ORM schema + client
│   ├── email/                  # Resend email wrapper
│   ├── types/                  # Shared TypeScript types + ServiceResult
│   └── validators/             # Zod schemas (input validation)
└── database/
    └── migrations/             # Raw SQL migrations (PostgreSQL 16)
```

**Package manager**: pnpm with workspaces
**Build system**: Turborepo (parallel task execution, cache)

---

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 15 (App Router, Server Components) |
| Language | TypeScript 5 — strict mode, `noUncheckedIndexedAccess` |
| Database | PostgreSQL 16 (NUMERIC money, JSONB metadata, BRIN indexes) |
| ORM | Drizzle ORM v0.38 |
| Auth | Clerk (JWT, org switching, webhooks) |
| Cache / Rate Limit | Redis 7 via ioredis |
| UI | React 19, Radix UI primitives, shadcn/ui, Tailwind CSS 4 |
| State | Zustand (client) + TanStack Query v5 (server state) |
| Email | Resend via `@meos/email` |
| Testing | Vitest (unit), Playwright (e2e) |
| Deployment | Vercel (app), Supabase / Neon (DB), Upstash (Redis) |

---

## Multi-Tenancy Model

MEOS uses a **two-level tenancy** model:

```
Organization (Clerk org)
  └── Entity (LLC / Corp / Trust / Nonprofit)
        └── All financial data scoped here
```

Every API request resolves:
1. **Clerk JWT** → `clerkUserId` → internal `user.id`
2. **Clerk org** → `clerkOrgId` → internal `organization.id`
3. **`X-Entity-Id` header** (or `meos-entity-id` cookie) → `entity.id`

The resolved `EntityContext` is passed to every service method:

```typescript
interface EntityContext {
  organizationId: string;   // Multi-tenancy boundary
  entityId: string;         // Sub-tenancy boundary
  userId: string;           // Actor for audit trail
  orgRole: OrgRole;         // owner | admin | member | viewer
  entityRole: EntityRole;   // entity_admin | accountant | viewer | ...
  permissions: Permission[]; // Resolved union of org + entity permissions
  entity: EntitySummary;    // Cached entity metadata
}
```

Row-level security (RLS) at the PostgreSQL layer enforces the same isolation, preventing any ORM bug from leaking cross-tenant data.

---

## API Architecture

All authenticated API routes go through `withEntityContext()` middleware (17 steps):

```
Clerk auth → User lookup → Rate limiting → Idempotency check
→ Org resolution → Org membership → Idempotency replay
→ Entity resolution → Entity membership → Permission resolution
→ Permission check → Build EntityContext → Handler
→ Store idempotency result → Add X-Request-Id
```

### Route options

```typescript
withEntityContext(handler, {
  permissions: ['journals:post'],          // All required
  anyPermission: ['admin:write'],          // At least one
  rateLimit: RATE_LIMIT_STRICT,            // { maxRequests: 10, windowSeconds: 60 }
  idempotency: { required: true },         // Require X-Idempotency-Key header
  orgLevelOnly: true,                      // Skip entity resolution
})
```

### Response shapes

All API responses use the `ServiceResult<T>` pattern:

```typescript
// Success
{ ok: true, data: T }

// Error
{ ok: false, error: { code, message, statusCode, details? } }
```

---

## Service Layer

Seven services encapsulate all business logic. Each method:
- Is wrapped with `withServiceHandler()` for consistent error logging
- Receives `EntityContext` as first argument
- Returns `ServiceResult<T>` (never throws)
- Writes to audit log on every mutation (fire-and-forget)

| Service | Responsibility |
|---------|---------------|
| `entityService` | Entity CRUD, soft delete, optimistic locking |
| `accountingService` | CoA, fiscal periods, journal entries, reports |
| `organizationService` | Org settings, member management |
| `entityMembershipService` | Entity member add/update/remove |
| `notificationService` | In-app notifications + preferences |
| `idempotencyService` | Idempotency key check/store (Redis + DB) |
| `auditService` | Append-only audit log (fire-and-forget) |

---

## Database Schema

### Core tables (packages/db/src/schema/core.ts)

| Table | Key columns |
|-------|-------------|
| `organizations` | `clerk_org_id`, `plan`, `slug`, soft-delete |
| `entities` | `organization_id`, `entity_type`, `jurisdiction`, `ein_encrypted`, `version` |
| `users` | `clerk_user_id`, `email`, `preferences` |
| `org_memberships` | `organization_id`, `user_id`, `role` |
| `entity_memberships` | `entity_id`, `user_id`, `role` |
| `plan_limits` | `plan`, `max_entities`, `max_users` |
| `audit_log` | `organization_id`, `entity_id`, `user_id`, `resource_type`, `action`, `changes` JSONB |

### Accounting tables (packages/db/src/schema/accounting.ts)

| Table | Key columns |
|-------|-------------|
| `accounts` | `entity_id`, `code`, `account_type`, `normal_balance`, `version`, soft-delete |
| `fiscal_periods` | `entity_id`, `start_date`, `end_date`, `status`, `version` |
| `journal_entries` | `entity_id`, `fiscal_period_id`, `entry_number`, `status`, `version`, soft-delete |
| `journal_lines` | `journal_entry_id`, `account_id`, `debit` NUMERIC(19,4), `credit` NUMERIC(19,4) |

### Money representation
- All monetary amounts: `NUMERIC(19,4)` — never `float`, never `integer cents`
- Exchange rates: `NUMERIC(19,8)` — 8 decimal precision
- Application layer: `Decimal.js` for arithmetic to avoid floating-point drift

### Soft deletes
- All mutable tables have `deleted_at TIMESTAMPTZ`
- All unique indexes include `WHERE deleted_at IS NULL` (partial indexes)
- Drizzle queries always include `isNull(table.deletedAt)` in WHERE clauses

### Optimistic locking
- All mutable rows have `version INTEGER NOT NULL DEFAULT 1`
- Every update checks `version = input.version` in WHERE clause
- If no row affected → STALE_VERSION error → client must re-fetch and retry

---

## Security Architecture

### Authentication
- **Clerk** handles all identity — JWT issued per session
- Clerk webhooks sync users/orgs/memberships to internal DB
- `withEntityContext()` always verifies Clerk session before any DB access

### Authorization
- **Two-level RBAC**: org role + entity role combined additively
- Permissions resolved at request time, stored in `EntityContext`
- Checked in middleware before calling the service layer

### EIN Encryption
- Employer Identification Numbers stored encrypted: `AES-256-GCM`
- IV: 12 bytes (NIST SP 800-38D compliant), fresh per encryption
- Key from `EIN_ENCRYPTION_KEY` env var (32-byte hex)
- Only last 4 digits stored unencrypted for display

### Rate Limiting
- Sliding window algorithm via Redis sorted sets
- `RATE_LIMIT_DEFAULT`: 60 req/min (read endpoints)
- `RATE_LIMIT_STRICT`: 10 req/min (write/financial endpoints)
- Fail-open if Redis unavailable

### Idempotency
- All financial POST routes require `X-Idempotency-Key` (UUID)
- Key scoped by `key:orgId:userId:endpoint` — prevents cross-user replay
- Cached in Redis (24h TTL) + PostgreSQL for durability

### Security Headers (next.config.ts)
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-XSS-Protection: 1; mode=block`
- `Content-Security-Policy` — self + Clerk domains

---

## Caching Strategy

Cache-aside pattern with Redis. All reads go through `cacheAside()`:

```
Read → Cache HIT → return cached
     → Cache MISS → load DB → populate cache (fire-and-forget) → return
```

Key TTLs (from `@meos/config`):
- Entity context: 5 min
- Chart of accounts: 30 min
- Plan limits: 1 hour
- Exchange rates: 1 hour

Cache invalidation on mutations:
- `deleteCache(cacheKeys.chartOfAccounts(entityId))` after any account/journal mutation
- Pattern invalidation via `invalidateCache(pattern)` uses Redis `SCAN` cursor loop (non-blocking)

---

## Audit Trail

Every mutation is logged to `audit_log` (fire-and-forget, non-blocking):

```typescript
await auditService.log(ctx, {
  action: 'create' | 'update' | 'delete' | 'post' | 'void',
  resourceType: 'entity' | 'account' | 'journal_entry' | ...,
  resourceId: string,
  changes: { before: Record<string, unknown>, after: Record<string, unknown> },
});
```

The audit log is append-only — no updates, no deletes. Protected by RLS.

---

## Product Ecosystem (Context)

MEOS is a **standalone product**. It does not depend on, and is not depended on by, the other products in this portfolio:

| Product | Description | Dependency |
|---------|-------------|-----------|
| **MEOS** | Business entity OS | Standalone |
| **CompanionAI** | AI companion (web + iOS) | Standalone |
| **myOS** | Psychological platform | Depends on CompanionAI |
| **Combo folder** | Hunter Upgrades: MCv5, Sentinel, MCP | Portfolio tooling |
