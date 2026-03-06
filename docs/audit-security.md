# /audit-security — Run Security Audit

## Instructions

Perform a comprehensive security audit on the Multi-Entity OS codebase. Check each category and report findings with severity levels.

### 1. Authentication & Authorization
- [ ] All API routes wrapped with `withEntityContext` middleware (not just `withAuth`)
- [ ] Entity context validated on every entity-scoped request
- [ ] RBAC permissions checked — not just authentication
- [ ] No direct DB queries bypassing entity scoping (`organization_id` + `entity_id`)
- [ ] Clerk webhook signatures verified (Svix)
- [ ] Session tokens have appropriate expiry
- [ ] No hardcoded secrets in source code
- [ ] Impersonation routes restricted to `admin:impersonate` permission only
- [ ] `withEntityContext` always wraps `withRateLimit` (correct nesting order)

### 2. Input Validation
- [ ] All API inputs validated with Zod before processing
- [ ] File uploads validated: type, size, content-type header matches actual content
- [ ] SQL injection: only parameterized queries (Drizzle handles this)
- [ ] XSS: all user content sanitized before rendering
- [ ] CSRF: tokens on all state-changing operations
- [ ] No `eval()`, `Function()`, or dynamic code execution
- [ ] URL parameters validated and typed
- [ ] `req.json()` wrapped in try/catch for clean 400 on malformed JSON (every POST/PATCH handler)
- [ ] UUID path parameters validated with `z.string().uuid()` schema
- [ ] Pagination params have max limits (`pageSize` capped at 100)

### 3. Data Isolation (Multi-Tenant)
```bash
# Find any raw SQL that might bypass tenant isolation
grep -rn "sql\`" apps/web/lib/ --include="*.ts" | grep -v "organization_id"
grep -rn "db\." apps/web/lib/services/ --include="*.ts" | grep -v "entityContext\|ctx"
```
- [ ] Every query includes `organization_id` filter
- [ ] Entity-scoped queries include `entity_id` filter
- [ ] No cross-tenant data leakage possible
- [ ] Soft-deleted records excluded from normal queries (`WHERE deleted_at IS NULL`)
- [ ] RLS policies enabled on ALL tables in PostgreSQL
- [ ] RLS policies tested with direct SQL (not just through the app)
- [ ] `audit_log` table has INSERT-only policy (immutable)
- [ ] Verify no service function returns data without passing through EntityContext scoping

### 4. Static Analysis — Tenant Isolation
```bash
# Custom ESLint-style checks to run weekly:

# 1. Find services that don't take EntityContext as first parameter
grep -rn "async function\|async (" apps/web/lib/services/ --include="*.ts" \
  | grep -v "ctx: EntityContext\|context: EntityContext\|// internal"

# 2. Find WHERE clauses missing organization_id
grep -rn "\.where(" apps/web/lib/services/ --include="*.ts" \
  | grep -v "organizationId\|organization_id"

# 3. Find any DELETE that isn't soft-delete
grep -rn "\.delete()" apps/web/lib/services/ --include="*.ts" \
  | grep -v "softDelete\|// hard delete OK"

# 4. Find any direct table access without entity scoping
grep -rn "db\.select\|db\.insert\|db\.update\|db\.delete" apps/web/lib/services/ --include="*.ts" \
  | grep -v "entityId\|entity_id\|organizationId\|organization_id"
```

### 5. Financial Data Integrity
- [ ] All money columns use `NUMERIC(19,4)` — never `FLOAT` or `REAL`
- [ ] Journal entry balance validation trigger exists and is active
- [ ] Fiscal period close check trigger prevents posting to closed periods
- [ ] Optimistic locking (`version` column) on all mutable financial records
- [ ] Idempotency keys enforced on financial mutations (journal entries, payments, intercompany)
- [ ] Bank reconciliation prevents double-matching
- [ ] Intercompany transactions create balanced entries in both entities

### 6. Encryption & Sensitive Data
```bash
# Find any plaintext sensitive data storage
grep -rn "ein\|ssn\|tax_id\|social_security" apps/web/lib/ packages/ --include="*.ts" \
  | grep -v "encrypted\|_last4\|encrypt\|decrypt\|// encrypted"

# Verify EIN encryption
grep -rn "ein" packages/db/src/schema/ --include="*.ts" \
  | grep -v "ein_encrypted\|ein_last4"
```
- [ ] EIN/tax IDs stored as `ein_encrypted` (BYTEA, AES-256-GCM) + `ein_last4` (TEXT)
- [ ] Encryption key stored in environment variable (`EIN_ENCRYPTION_KEY`)
- [ ] Encryption key never logged or included in API responses
- [ ] Decryption only happens in service layer, never in API response serialization
- [ ] No PII in URL parameters or query strings
- [ ] Audit log does NOT store decrypted sensitive values in `changes` JSONB

### 7. API Security
- [ ] Rate limiting on all public endpoints (Redis-based, per-user, per-endpoint)
- [ ] CORS configured correctly (not `*` — only specific origins)
- [ ] Response headers: CSP, X-Frame-Options, HSTS, X-Content-Type-Options
- [ ] Error responses don't leak stack traces or internal details
- [ ] File download endpoints validate access permissions before generating signed URLs
- [ ] Webhook endpoints validate signatures (Clerk/Svix, Plaid, Stripe)
- [ ] `X-Request-ID` header included on every response for correlation
- [ ] Rate limit headers included: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`
- [ ] No `NEXT_PUBLIC_` environment variables contain secrets

### 8. JSONB Column Validation
```bash
# Find all JSONB columns and verify they have validation
grep -rn "jsonb\|json(" packages/db/src/schema/ --include="*.ts"
```
- [ ] All JSONB columns (`settings`, `metadata`, `changes`) validated before storage
- [ ] JSONB data has TypeScript types (not just `Record<string, unknown>`)
- [ ] No arbitrary user input stored in JSONB without sanitization
- [ ] JSONB columns have reasonable size limits in application layer

### 9. Environment & Secrets
```bash
# Check for leaked secrets
grep -rn "sk_\|pk_live\|secret_\|password=\|apikey=\|api_key=" . \
  --include="*.ts" --include="*.tsx" --include="*.js" \
  --exclude-dir=node_modules --exclude-dir=.next --exclude-dir=.git \
  | grep -v ".env" | grep -v "process.env" | grep -v "// example"

# Check for NEXT_PUBLIC_ leaking server secrets
grep -rn "NEXT_PUBLIC_" .env* | grep -i "secret\|key\|password\|token"
```
- [ ] All secrets in environment variables
- [ ] `.env*` files in `.gitignore`
- [ ] No secrets in client-side code (`NEXT_PUBLIC_` prefix audit)
- [ ] Database connection uses SSL in production (`?sslmode=require`)
- [ ] `.env.example` has placeholder values, not real secrets
- [ ] Redis connection uses TLS in production

### 10. Dependency Audit
```bash
pnpm audit
npx better-npm-audit audit
```
- [ ] No critical vulnerabilities in dependencies
- [ ] Dependencies up to date (check major versions)
- [ ] Lock file committed and consistent
- [ ] No deprecated packages in use
- [ ] Verify Clerk SDK, Drizzle ORM, and Zod are on latest stable versions

### 11. Database Security
- [ ] Database user for the app has minimal privileges (no SUPERUSER, no CREATE DATABASE)
- [ ] Separate database user for migrations (with DDL privileges)
- [ ] Connection pooling configured (max connections limited)
- [ ] `pg_stat_statements` enabled for query monitoring
- [ ] Slow query logging enabled (`log_min_duration_statement = 500`)
- [ ] No raw SQL strings constructed from user input (even with Drizzle, check for `sql.raw()`)
- [ ] Backup schedule configured and tested

### 12. Logging & Monitoring
- [ ] All mutations logged to `audit_log` table with `request_id`, `user_id`, `impersonated_by`
- [ ] No sensitive data in logs (passwords, tokens, encrypted fields)
- [ ] Error tracking configured (Sentry or equivalent)
- [ ] Rate limit violations logged for abuse detection
- [ ] Failed auth attempts logged
- [ ] Suspicious activity patterns detectable (e.g., rapid entity switching, bulk data export)

### 13. Output Report
Generate a report at `docs/security-audit-{{DATE}}.md` with:
- **CRITICAL**: Must fix before deploy (auth bypass, data leakage, unencrypted sensitive data)
- **HIGH**: Fix within current sprint (missing validation, weak permissions, missing RLS policies)
- **MEDIUM**: Fix within 2 sprints (missing rate limits, header hardening, JSONB validation)
- **LOW**: Track in backlog (dependency updates, logging improvements, monitoring gaps)

Include specific file paths, line numbers, and suggested fixes for each finding.

### 14. Automated Checks (Add to CI/CD)
```bash
# These should run on every PR:

# 1. TypeScript strict mode — no `any` leaks
grep -rn ": any" apps/web/lib/services/ --include="*.ts" | wc -l
# Target: 0

# 2. All routes have auth middleware
find apps/web/app/api/v1 -name "route.ts" -exec grep -L "withEntityContext\|withAuth" {} \;
# Target: only /api/health and webhook routes

# 3. No console.log in production code
grep -rn "console\.log" apps/web/lib/ apps/web/app/ --include="*.ts" --include="*.tsx" \
  | grep -v "// debug\|// TODO: remove"
# Target: 0

# 4. All services return ServiceResult (no raw throws for business logic)
grep -rn "throw new Error\|throw new AppError" apps/web/lib/services/ --include="*.ts" \
  | grep -v "// infrastructure error\|// programmer error"
# Target: 0 (services should return { success: false, error } instead)

# 5. Verify tenant isolation in new queries
grep -rn "db\.\(select\|insert\|update\|delete\)" apps/web/lib/services/ --include="*.ts" \
  | grep -v "organizationId\|organization_id"
# Target: 0

# 6. No floating point money
grep -rn "float\|real\|double\|FLOAT\|REAL\|DOUBLE" packages/db/src/schema/ --include="*.ts" \
  | grep -v "// non-monetary"
# Target: 0

# 7. All PATCH handlers extract version for optimistic locking
find apps/web/app/api/v1 -name "route.ts" -exec grep -L "version" {} \; \
  | xargs grep -l "PATCH"
# Target: 0 (every PATCH route should reference version)
```
