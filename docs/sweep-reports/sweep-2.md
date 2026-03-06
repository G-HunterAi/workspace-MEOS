# Sweep 2 Report — 2026-02-28

## Summary
- **Passes to convergence**: 7 (Passes 1–3 finding/fixing; Pass 4 finding/fixing; Passes 5–7 three consecutive clean)
- **Findings**: 9 (0 HIGH, 3 MEDIUM, 6 LOW)
- **Fixed**: 9
- **Remaining**: 0
- **Status**: CONVERGED (3 consecutive clean passes with 0 HIGH/MEDIUM)
- **Typecheck**: 6/6 packages, zero errors (FULL TURBO)

---

## MEDIUM Findings

### [MEDIUM-1] `invalidateCache()` uses O(N) blocking `redis.keys()`
- **File**: `apps/web/lib/utils/cache.ts`
- **Found in**: Pass 1
- **Description**: `redis.keys(pattern)` scans the entire Redis keyspace in a single blocking command. In production with large keyspaces this stalls the Redis event loop and degrades all cache/rate-limit operations simultaneously.
- **Fix Applied**: Replaced with a `SCAN` cursor loop iterating in batches of 100 keys — non-blocking and safe on any keyspace size.

### [MEDIUM-2] Missing critical security headers in `next.config.ts`
- **File**: `apps/web/next.config.ts`
- **Found in**: Pass 1
- **Description**: The security headers block was missing three critical headers:
  - `Strict-Transport-Security` (HSTS) — forces HTTPS, blocks protocol downgrade attacks
  - `X-XSS-Protection` — defence-in-depth for legacy browsers
  - `Content-Security-Policy` — blocks XSS, clickjacking, and data injection
- **Fix Applied**: Added all three. CSP permits `self` + Clerk auth domains. HSTS set to 1 year with `includeSubDomains`.

### [MEDIUM-3] `notifications:write` missing from `member` and `viewer` org roles
- **File**: `apps/web/lib/auth/permissions.ts`
- **Found in**: Pass 4
- **Description**: `notifications/preferences/route.ts` PUT requires `notifications:write`, but `member` and `viewer` roles only had `notifications:read`. Regular org members could view their notification preferences but couldn't update them — the write operation would always return 403.
- **Fix Applied**: Added `'notifications:write'` to both `member` and `viewer` in `ORG_ROLE_PERMISSIONS`.

---

## LOW Findings

### [LOW-1] No rate limit on entity PATCH/DELETE routes
- **File**: `apps/web/app/api/v1/entities/[id]/route.ts`
- **Found in**: Pass 2
- **Description**: Entity update and delete routes had no `rateLimit` option while all other write routes use `RATE_LIMIT_STRICT`.
- **Fix Applied**: Added `rateLimit: RATE_LIMIT_STRICT` to PATCH and DELETE handlers.

### [LOW-2] No rate limit on entity members POST route
- **File**: `apps/web/app/api/v1/entities/[id]/members/route.ts`
- **Found in**: Pass 2
- **Description**: Entity membership creation had no rate limiting.
- **Fix Applied**: Added `rateLimit: RATE_LIMIT_STRICT` to POST handler.

### [LOW-3] No rate limit on entity member PATCH/DELETE routes
- **File**: `apps/web/app/api/v1/entities/[id]/members/[memberId]/route.ts`
- **Found in**: Pass 2
- **Description**: Entity member role update and removal had no rate limiting.
- **Fix Applied**: Added `rateLimit: RATE_LIMIT_STRICT` to both PATCH and DELETE handlers.

### [LOW-4] No rate limit on organization members PATCH route
- **File**: `apps/web/app/api/v1/organizations/members/[id]/route.ts`
- **Found in**: Pass 2
- **Description**: Org member role update had no rate limiting.
- **Fix Applied**: Added `rateLimit: RATE_LIMIT_STRICT` to PATCH handler.

### [LOW-5] No rate limit on organization PATCH route
- **File**: `apps/web/app/api/v1/organizations/route.ts`
- **Found in**: Pass 2
- **Description**: Organization settings update had no rate limiting.
- **Fix Applied**: Added `rateLimit: RATE_LIMIT_STRICT` to PATCH handler.

### [LOW-6] No permission check on `organizations/usage` GET
- **File**: `apps/web/app/api/v1/organizations/usage/route.ts`
- **Found in**: Pass 4
- **Description**: The plan usage stats endpoint (entity count, user count, plan details) was accessible to any authenticated org member with no permission requirement — `withOrgContext(handler)` with no options.
- **Fix Applied**: Added `{ permissions: ['admin:read'] }` — now restricted to owner/admin roles.

---

## Previously Deferred LOWs (Sweep 1) — Status Unchanged

| Finding | Status |
|---------|--------|
| [LOW-1] `ein_encrypted` BYTEA vs text type mismatch | DEFERRED — Functional, needs migration |
| [LOW-2] Entity partial indexes missing `WHERE` in Drizzle schema | DEFERRED — SQL-authoritative |
| [LOW-3] BRIN indexes SQL-only, not in Drizzle schema | DEFERRED — PostgreSQL-specific |
| [LOW-4] `priceMonthyCents` typo in Drizzle schema | DEFERRED — Cosmetic, needs migration |

---

## Convergence Log

| Pass | Result | New Findings |
|------|--------|-------------|
| Pass 1 | Dirty | MEDIUM-1, MEDIUM-2 |
| Pass 2 | Dirty | LOW-1 through LOW-5 |
| Pass 3 | Clean (1st) | 0 |
| Pass 4 | Dirty | MEDIUM-3, LOW-6 (streak reset) |
| Pass 5 | Clean (1st) | 0 |
| Pass 6 | Clean (2nd) | 0 |
| Pass 7 | Clean (3rd) | 0 ✅ CONVERGED |

---

## Verification
```
$ pnpm typecheck
 Tasks:    6 successful, 6 total
 Cached:   6 cached, 6 total
 Time:     224ms >>> FULL TURBO
```
All 6 packages pass with zero errors.

---

## Files Changed

| File | Change |
|------|--------|
| `apps/web/lib/utils/cache.ts` | `invalidateCache()`: `redis.keys()` → SCAN cursor loop |
| `apps/web/next.config.ts` | Added HSTS, X-XSS-Protection, Content-Security-Policy headers |
| `apps/web/app/api/v1/entities/[id]/route.ts` | Added `rateLimit: RATE_LIMIT_STRICT` to PATCH + DELETE |
| `apps/web/app/api/v1/entities/[id]/members/route.ts` | Added `rateLimit: RATE_LIMIT_STRICT` to POST |
| `apps/web/app/api/v1/entities/[id]/members/[memberId]/route.ts` | Added `rateLimit: RATE_LIMIT_STRICT` to PATCH + DELETE |
| `apps/web/app/api/v1/organizations/members/[id]/route.ts` | Added `rateLimit: RATE_LIMIT_STRICT` to PATCH |
| `apps/web/app/api/v1/organizations/route.ts` | Added `rateLimit: RATE_LIMIT_STRICT` to PATCH |
| `apps/web/lib/auth/permissions.ts` | Added `notifications:write` to `member` and `viewer` org roles |
| `apps/web/app/api/v1/organizations/usage/route.ts` | Added `{ permissions: ['admin:read'] }` to GET handler |
