# COORDINATION.md — Cross-Stream Coordination

> How 6 parallel Claude Code terminals avoid stepping on each other.
> Read this before starting any stream work.

---

## Part 1: Shared Interface Contracts

These types are the contract between streams. They live in `packages/types/` and
`packages/validators/`. **No stream may change a shared interface without updating this
file and notifying dependent streams.**

### EntityContext (owned by S1, consumed by ALL)

```typescript
// packages/types/src/entity-context.ts
// S1 OWNS this. All other streams consume it as read-only.

export interface EntityContext {
  organizationId: string;       // UUID — from Clerk session
  entityId: string;             // UUID — from cookie/header
  userId: string;               // UUID — from Clerk session
  orgRole: OrgRole;             // User's role at the org level
  entityRole: EntityRole;       // User's role for this specific entity
  permissions: Permission[];    // Resolved permission set
  entity: EntityRecord;         // Hydrated entity (name, type, settings, currency)
  impersonatedBy?: string;      // If admin is impersonating, this is the real admin's userId
}

export type OrgRole = 'owner' | 'admin' | 'member' | 'viewer';

export type EntityRole =
  | 'entity_admin'
  | 'accountant'
  | 'compliance_officer'
  | 'hr_manager'
  | 'viewer';

export type Permission =
  | 'entities:read' | 'entities:write' | 'entities:delete'
  | 'accounts:read' | 'accounts:write'
  | 'journals:read' | 'journals:write' | 'journals:post' | 'journals:void'
  | 'documents:read' | 'documents:write' | 'documents:delete'
  | 'compliance:read' | 'compliance:write'
  | 'people:read' | 'people:write' | 'people:delete'
  | 'banking:read' | 'banking:write' | 'banking:reconcile'
  | 'reports:read' | 'reports:write' | 'reports:export'
  | 'intercompany:read' | 'intercompany:write' | 'intercompany:eliminate'
  | 'admin:read' | 'admin:write' | 'admin:impersonate'
  | 'notifications:read' | 'notifications:write'
  | 'departments:read' | 'departments:write' | 'departments:delete'
  | 'people:terminate' | 'people:transfer'
  | 'banking:link' | 'banking:disconnect'
  | 'fiscal-periods:close' | 'fiscal-periods:reopen'
  | 'compliance:submit' | 'compliance:auto-generate';
```

### ApiResponse Envelope (owned by S1, consumed by ALL)

```typescript
// packages/types/src/api.ts

export interface ApiResponse<T = unknown> {
  data: T | null;
  error: ApiError | null;
  meta: ApiMeta | null;
}

export interface ApiError {
  code: string;          // Machine-readable: 'NOT_FOUND', 'VALIDATION_ERROR', 'FORBIDDEN'
  message: string;       // Human-readable
  details?: unknown;     // Zod errors, field-level errors, etc.
}

export interface ApiMeta {
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  cursor?: string;        // Cursor for high-volume endpoints (audit_log, transactions)
  nextCursor?: string;    // Next page cursor
  [key: string]: unknown; // Extensible for module-specific metadata
}
```

### ServiceResult (owned by S1, consumed by ALL)

```typescript
// packages/types/src/service.ts

export type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: AppError };

export class AppError extends Error {
  constructor(
    public code: string,
    public message: string,
    public statusCode: number = 500,
    public context?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
  }

  static notFound(resource: string, id: string): AppError {
    return new AppError('NOT_FOUND', `${resource} ${id} not found`, 404);
  }

  static forbidden(action: string): AppError {
    return new AppError('FORBIDDEN', `Not authorized to ${action}`, 403);
  }

  static validation(details: unknown): AppError {
    return new AppError('VALIDATION_ERROR', 'Validation failed', 400, { details });
  }

  static conflict(message: string): AppError {
    return new AppError('CONFLICT', message, 409);
  }
}
```

### Middleware Signature (owned by S1, consumed by ALL)

```typescript
// packages/types/src/middleware.ts

export type ProtectedHandler = (
  req: NextRequest,
  ctx: EntityContext,
  routeContext: { params: Promise<Record<string, string>> }
) => Promise<NextResponse>;

export interface MiddlewareOptions {
  permissions?: Permission[];      // Required permissions (ALL must match)
  anyPermission?: Permission[];    // Required permissions (ANY must match)
  orgLevelOnly?: boolean;          // Skip entity context resolution
}

// Usage in route handlers:
// export const GET = withEntityContext(handler, { permissions: ['accounts:read'] });
```

### AuditLog Payload (owned by S1, consumed by ALL)

```typescript
// packages/types/src/audit.ts

export interface AuditPayload {
  action: 'create' | 'update' | 'delete' | 'post' | 'void' | 'reconcile' | 'export';
  resourceType: string;    // 'journal_entry', 'document', 'person', etc.
  resourceId: string;      // UUID of the affected record
  changes?: {
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  };
}

// Services call: await auditService.log(ctx, payload)
// S1 handles storage — other streams just call the function
```

### IdempotencyConfig (owned by S1, consumed by S2, S4, S5)

```typescript
// packages/types/src/idempotency.ts
// Used by financial mutation endpoints

export interface IdempotencyConfig {
  required: boolean;         // true for financial endpoints
  ttlHours: number;         // How long to cache responses (default: 24)
}

// Middleware checks Idempotency-Key header on POST/PATCH/DELETE for configured routes
```

---

## Part 2: Ownership Map

Every file path has exactly one owning stream. If you need to modify something you
don't own, coordinate with the owner first.

### S1 — Foundation & Auth OWNS:
```
apps/web/app/(auth)/                      # Auth pages
apps/web/app/(dashboard)/entities/        # Entity management
apps/web/app/(dashboard)/settings/        # Settings
apps/web/app/(dashboard)/admin/           # Admin panel
apps/web/app/api/v1/auth/                 # Auth webhook
apps/web/app/api/v1/organizations/        # Org management
apps/web/app/api/v1/entities/             # Entity CRUD
apps/web/app/api/v1/search/               # Global search
apps/web/app/api/v1/notifications/        # Notifications
apps/web/app/api/v1/admin/                # Admin endpoints
apps/web/app/layout.tsx                   # Root layout
apps/web/app/(dashboard)/layout.tsx       # Dashboard layout
apps/web/lib/auth/                        # Auth utilities
apps/web/lib/middleware/                   # All middleware
apps/web/components/shared/               # Shared components (sidebar, header, entity switcher)
packages/types/                           # ALL shared types
packages/config/                          # ALL shared configs
database/migrations/001_*                 # Core schema migration
docker-compose.yml
turbo.json
```

### S2 — Accounting Engine OWNS:
```
apps/web/app/(dashboard)/accounting/
apps/web/app/(dashboard)/intercompany/
apps/web/app/api/v1/accounts/
apps/web/app/api/v1/journal-entries/
apps/web/app/api/v1/fiscal-periods/
apps/web/app/api/v1/reports/trial-balance
apps/web/app/api/v1/reports/income-statement
apps/web/app/api/v1/reports/balance-sheet
apps/web/app/api/v1/reports/cash-flow
apps/web/app/api/v1/reports/general-ledger
apps/web/app/api/v1/intercompany/
apps/web/lib/services/accounting.service.ts
apps/web/lib/services/journal.service.ts
apps/web/lib/services/intercompany.service.ts
apps/web/components/modules/accounting/
apps/web/components/modules/intercompany/
packages/validators/src/accounting.ts
packages/validators/src/journal.ts
packages/validators/src/intercompany.ts
packages/db/src/schema/accounting.ts
database/migrations/003_*
database/migrations/007_*
```

### S3 — Compliance & Documents OWNS:
```
apps/web/app/(dashboard)/documents/
apps/web/app/(dashboard)/compliance/
apps/web/app/api/v1/documents/
apps/web/app/api/v1/compliance/
apps/web/lib/services/document.service.ts
apps/web/lib/services/compliance.service.ts
apps/web/lib/services/esign.service.ts
apps/web/components/modules/documents/
apps/web/components/modules/compliance/
packages/validators/src/documents.ts
packages/validators/src/compliance.ts
packages/db/src/schema/documents.ts
packages/db/src/schema/compliance.ts
database/migrations/004_*
```

### S4 — HR & People OWNS:
```
apps/web/app/(dashboard)/hr/
apps/web/app/api/v1/people/
apps/web/lib/services/people.service.ts
apps/web/lib/services/payroll.service.ts
apps/web/lib/services/onboarding.service.ts
apps/web/components/modules/hr/
packages/validators/src/people.ts
packages/validators/src/payroll.ts
packages/db/src/schema/people.ts
packages/db/src/schema/payroll.ts
database/migrations/005_*
```

### S5 — Banking & Transactions OWNS:
```
apps/web/app/(dashboard)/banking/
apps/web/app/api/v1/bank-accounts/
apps/web/app/api/v1/transactions/
apps/web/lib/services/banking.service.ts
apps/web/lib/services/plaid.service.ts
apps/web/lib/services/reconciliation.service.ts
apps/web/lib/services/payment.service.ts
apps/web/components/modules/banking/
packages/validators/src/banking.ts
packages/validators/src/transactions.ts
packages/db/src/schema/banking.ts
database/migrations/006_*
```

### S6 — Reporting & Dashboard OWNS:
```
apps/web/app/(dashboard)/reports/
apps/web/app/(dashboard)/page.tsx         # Dashboard home
apps/web/app/api/v1/reports/consolidated
apps/web/app/api/v1/reports/export
apps/web/lib/services/report.service.ts
apps/web/lib/services/dashboard.service.ts
apps/web/lib/services/export.service.ts
apps/web/components/modules/reports/
apps/web/components/modules/dashboard/
packages/validators/src/reports.ts
packages/db/src/schema/reports.ts (saved reports, schedules)
```

### Gray Areas — Explicit Assignments:

| Feature                              | Owner | Why                                            |
|--------------------------------------|-------|------------------------------------------------|
| Notification when filing is overdue  | S3    | S3 owns compliance logic; calls S1's notif API |
| Dashboard KPI widgets                | S6    | S6 owns dashboard; queries S2-S5 read APIs     |
| Intercompany journal creation        | S2    | S2 owns all journal logic                      |
| Intercompany fund transfer           | S5    | S5 owns banking; calls S2's journal API        |
| Entity sidebar navigation            | S1    | S1 owns all shared layout                      |
| Global search indexing pipeline      | S1    | S1 owns search infra; each stream emits events |
| Audit log for any module's mutation  | S1    | S1 owns audit; streams call `auditService.log` |
| Payroll → journal entry creation     | S4    | S4 owns payroll; calls S2's journal API        |
| PDF export of financial statements   | S6    | S6 owns all export; S2 provides data queries   |

---

## Part 3: Merge Protocol

### Branch Strategy
Each stream works on its own branch: `stream/s1-week-N`, `stream/s2-week-N`, etc.

### Merge Order (Every Week)
```
1. S1 (Foundation) merges to main FIRST
   ↓ All other streams rebase on main
2. S2 (Accounting) merges
   ↓ S3-S6 rebase
3. S3 (Compliance) merges
   ↓ S4-S6 rebase
4. S4 (HR) merges
   ↓ S5-S6 rebase
5. S5 (Banking) merges
   ↓ S6 rebases
6. S6 (Reporting) merges
```

### Why This Order
- S1 provides infrastructure that all streams depend on — goes first
- S2 provides accounting interfaces (accounts, journals) that S5 and S6 depend on
- S6 goes last because it consumes data from all other streams

### Merge Checklist (Every Stream, Every Merge)
```
□ pnpm typecheck passes
□ pnpm lint passes
□ pnpm test passes (at least unit tests)
□ No changes to files outside your ownership (see Part 2)
□ If you touched packages/types or packages/validators:
  □ Updated COORDINATION.md with interface changes
  □ Notified dependent streams
□ Updated STREAM_N_STATUS.md
□ No .env values committed
□ Migration file (if any) has correct sequential number
```

### Conflict Resolution Rules
1. If two streams touch the same file, the **owning stream wins**
2. If neither owns the file (e.g., `package.json` dependencies), the earlier stream in
   merge order wins and the later stream adapts
3. If streams disagree on a shared interface, escalate to DECISIONS.md — add a new
   decision record and resolve before merging

---

## Part 4: Cross-Stream Communication Patterns

### Pattern A: Stream Needs Data From Another Stream
**Example:** S6 (Reporting) needs account balances from S2 (Accounting)

Do NOT import S2's service directly. Instead:
1. S2 exposes an internal API: `GET /api/v1/accounts/[id]/balance?from=&to=`
2. S6 calls that API via server-side `fetch` with the entity context forwarded
3. This preserves stream isolation and ensures S2's auth/validation always runs

### Pattern B: Stream Needs to Trigger Action in Another Stream
**Example:** S5 (Banking) needs to create a journal entry when a payment is processed

Do NOT import S2's service. Instead:
1. S5 calls `POST /api/v1/journal-entries` with the appropriate payload
2. S2's API validates, creates the entry, and returns it
3. S5 stores the `journal_entry_id` reference on its own record

### Pattern C: Stream Needs to Send Notifications
**Example:** S3 (Compliance) needs to alert users about overdue filings

1. S3 calls `POST /api/internal/notifications` (S1's internal API)
2. Payload: `{ userId, title, body, type: 'compliance_overdue', actionUrl }`
3. S1 handles delivery (in-app + email)

### Pattern D: Stream Needs to Log an Audit Event
1. Import `auditService` from S1's shared service (this is the ONE exception to
   "don't import across streams" — audit is a pure utility)
2. Call `await auditService.log(ctx, { action, resourceType, resourceId, changes })`
3. S1 handles storage and indexing

### Pattern E: Stream Needs to Invalidate Cache
**Example:** S2 (Accounting) posts a journal entry, needs to invalidate S6's dashboard cache

1. S2 calls its own `POST /api/v1/journal-entries/[id]/post` handler
2. After success, S2 publishes a cache invalidation event: `cacheService.invalidate('dashboard:*', ctx.entityId)`
3. S1's cacheService handles the actual Redis DEL
4. S6's dashboard widgets will re-fetch on next request (cache-aside pattern)

### Pattern F: Stream Needs Bulk Data for Reports
**Example:** S6 (Reporting) needs all journal entries for a date range to build financial statements

1. S6 does NOT call `GET /api/v1/journal-entries?from=&to=` — too slow for large datasets
2. Instead, S6 calls S2's **internal** data query: `POST /api/internal/accounting/report-data`
3. Internal APIs skip rate limiting but still require EntityContext
4. This pattern is ONLY for report generation — normal CRUD goes through public APIs

---

## Part 5: Cross-Stream Dependency Summary

```
S1 ← no dependencies (foundation)
S2 ← S1 (auth, entity context)
S3 ← S1 (auth, notifications, document storage)
S4 ← S1 (auth), S2 (journal entries for payroll)
S5 ← S1 (auth), S2 (journal entries for reconciliation)
S6 ← S1 (auth), S2 (accounting data), S3-S5 (read APIs for dashboards)
```

---

## Part 6: Pre-Auth Work (Week 1)

S2-S6 are blocked on S1 for auth middleware, but can do ALL of the following before auth is ready:

### What Can Be Done Without Auth
| Category | Examples | Why No Auth Needed |
|----------|----------|--------------------|
| Drizzle schemas | Table definitions, relations, indexes | Schema files don't import auth |
| Zod validators | Input/filter/update schemas | Pure data validation, no auth |
| SQL migrations | CREATE TABLE statements | Database DDL, no app code |
| Unit tests for validators | Schema.parse() assertions | No HTTP layer involved |
| Utility functions | S3 client, file validation, Plaid client skeleton | Uses env vars, not auth |
| UI components | Widget framework, form components, layouts | React components, no API calls |
| Mock data | Faker-based data generators, Storybook stories | Frontend only |
| Service stubs | Function signatures with TODO bodies | Establishes interfaces |

### What Requires Auth (Wire Up After S1 Delivers)
| Category | Why Auth Needed |
|----------|-----------------|
| API route handlers | `withEntityContext` wraps every handler |
| Service implementations | Need `EntityContext` for tenant scoping |
| Integration tests | Need authenticated HTTP requests |
| E2E tests | Need Clerk session tokens |

### Expected Week 1 Timeline
```
Day 1-2: S1 delivers Docker Compose + database + migration runner
Day 1-3: S2-S6 build schemas, validators, migrations, unit tests (in parallel)
Day 3-4: S1 delivers Clerk auth + withAuth middleware
Day 3-5: S2-S6 wire up API routes with auth middleware
Day 5:   All streams merge to main (S1 first, then S2-S6 in order)
```

---

## Part 7: Weekly Sync Checklist

At the start of each week, every stream should:

```
1. Pull latest main
2. Read ALL STREAM_*_STATUS.md files — know what others completed
3. Check DECISIONS.md for any new decisions that affect your stream
4. Check PATTERNS.md for any new patterns you should adopt
5. Check DANGER_ZONES.md for any new warnings
6. Read your own STREAM_N_STATUS.md "Next" section — that's your tasklist
7. Verify any cross-stream dependencies are actually available on main
8. Start building
```

---

## Part 8: Rollback Protocol

### If a Stream's Merge Breaks Main
```
1. STOP — No other streams merge until resolved
2. The breaking stream has 2 hours to fix and re-merge
3. If not fixable in 2 hours:
   a. Revert the merge: `git revert -m 1 <merge-commit>`
   b. Breaking stream creates a hotfix branch: `hotfix/s{N}-week-{W}`
   c. Other streams continue from the reverted main
   d. Breaking stream's work rolls into next week
4. Post-mortem: Add entry to DECISIONS.md explaining what broke and why
```

### If a Shared Interface Change Breaks Downstream
```
1. The stream that changed the interface is responsible for fixing ALL downstream consumers
2. This is why interface changes require COORDINATION.md updates BEFORE merging
3. If the fix is too large, revert the interface change and discuss in DECISIONS.md
```

### Database Migration Rollback
```
1. Every migration MUST have a corresponding rollback script in database/rollbacks/
2. Rollback naming: if migration is 003_accounting.sql, rollback is 003_accounting_rollback.sql
3. Rollback scripts must be tested before merge
4. In production: never rollback migrations that dropped columns — plan forward-only
```

---

## Part 9: Health Check Commands

Every stream should be able to verify the full system is working after a merge:

### Quick Health Check (Run After Every Rebase)
```bash
# Verify TypeScript compilation
pnpm typecheck

# Verify all packages build
pnpm build

# Run unit tests
pnpm test

# Verify database is up and migrations applied
curl -s http://localhost:3000/api/health | jq .
```

### Full Health Check (Run Before Merge to Main)
```bash
# Everything in Quick Health Check, plus:

# Integration tests
pnpm test:integration

# Verify no tenant isolation leaks
pnpm test -- --grep "tenant isolation"

# Check for TypeScript any usage
grep -rn ": any" apps/web/lib/services/ --include="*.ts" | grep -v "// eslint-disable"

# Verify all API routes have auth middleware
grep -rLn "withEntityContext\|withAuth" apps/web/app/api/v1/**/route.ts

# Check migration sequence
ls -la database/migrations/*.sql
```
