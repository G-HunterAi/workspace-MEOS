# PATTERNS.md — Canonical Code Patterns

> When you solve a problem that will recur across streams, document the pattern here.
> When you start a task that might have a pattern, check here first.
> Copy patterns verbatim. Consistency beats cleverness.

---

## Pattern Index

1. [Entity-Scoped Paginated List Query](#1-entity-scoped-paginated-list-query)
2. [Service Function with Error Handling](#2-service-function-with-error-handling)
3. [API Route Handler with Full Middleware](#3-api-route-handler-with-full-middleware)
4. [Zod Schema with Pagination Filters](#4-zod-schema-with-pagination-filters)
5. [Server Component Data Fetching Page](#5-server-component-data-fetching-page)
6. [Client Component Form with Validation](#6-client-component-form-with-validation)
7. [Soft Delete with Filtered Queries](#7-soft-delete-with-filtered-queries)
8. [Audit Logging on Mutations](#8-audit-logging-on-mutations)
9. [Cross-Stream API Call (Server-Side)](#9-cross-stream-api-call-server-side)
10. [Money Handling](#10-money-handling)
11. [Date/Time Handling](#11-datetime-handling)
12. [Error Boundary Component](#12-error-boundary-component)
13. [Database Transaction (Atomic Mutations)](#13-database-transaction-atomic-mutations)
14. [Optimistic Locking (Concurrent Edit Safety)](#14-optimistic-locking-concurrent-edit-safety)
15. [Idempotency Key (Financial Operation Safety)](#15-idempotency-key-financial-operation-safety)
16. [Redis Cache-Aside Pattern](#16-redis-cache-aside-pattern)
17. [Webhook Handler with Signature Verification](#17-webhook-handler-with-signature-verification)
18. [Retry with Exponential Backoff (External Service Calls)](#18-retry-with-exponential-backoff-external-service-calls)
19. [EIN/Tax ID Encryption](#19-eintax-id-encryption)

---

## 1. Entity-Scoped Paginated List Query

Every list query follows this exact shape. No variations.

```typescript
// In a service file, e.g., lib/services/accounts.service.ts

import { db } from '@/lib/db/client';
import { accounts } from '@multi-entity-os/db/schema';
import { and, eq, isNull, ilike, desc, asc, sql, count } from 'drizzle-orm';
import type { EntityContext } from '@multi-entity-os/types';

interface ListFilters {
  page: number;
  pageSize: number;
  sort: string;
  order: 'asc' | 'desc';
  search?: string;
  status?: string;
}

async function list(ctx: EntityContext, filters: ListFilters) {
  const { page, pageSize, sort, order, search, status } = filters;
  const offset = (page - 1) * pageSize;

  // Build WHERE conditions — ALWAYS start with org + entity + not deleted
  const conditions = [
    eq(accounts.organizationId, ctx.organizationId),
    eq(accounts.entityId, ctx.entityId),
    isNull(accounts.deletedAt),
  ];

  // Add optional filters
  if (search) {
    conditions.push(ilike(accounts.name, `%${search}%`));
  }
  if (status) {
    conditions.push(eq(accounts.status, status));
  }

  const where = and(...conditions);

  // Run data + count in parallel
  const [data, [{ total }]] = await Promise.all([
    db
      .select()
      .from(accounts)
      .where(where)
      .orderBy(order === 'asc' ? asc(accounts[sort]) : desc(accounts[sort]))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ total: count() })
      .from(accounts)
      .where(where),
  ]);

  return { data, total };
}
```

**Rules:**
- `organizationId` + `entityId` + `isNull(deletedAt)` are ALWAYS the first three conditions
- Data query and count query run in `Promise.all`, never sequentially
- Offset-based pagination (not cursor-based — simpler, works for our scale)
- Sort field validated by Zod schema before reaching this function

---

## 2. Service Function with Error Handling

```typescript
// Standard shape for a service mutation

import { db } from '@/lib/db/client';
import { accounts } from '@multi-entity-os/db/schema';
import { eq, and, isNull } from 'drizzle-orm';
import { AppError, type ServiceResult } from '@multi-entity-os/types';
import type { EntityContext } from '@multi-entity-os/types';
import type { CreateAccountInput } from '@multi-entity-os/validators';

async function create(
  ctx: EntityContext,
  input: CreateAccountInput
): Promise<ServiceResult<typeof accounts.$inferSelect>> {
  try {
    // Check for duplicates (entity-scoped)
    const existing = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        and(
          eq(accounts.entityId, ctx.entityId),
          eq(accounts.accountNumber, input.accountNumber),
          isNull(accounts.deletedAt)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return {
        success: false,
        error: AppError.conflict(`Account number ${input.accountNumber} already exists`),
      };
    }

    // Insert
    const [record] = await db
      .insert(accounts)
      .values({
        ...input,
        organizationId: ctx.organizationId,
        entityId: ctx.entityId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    return { success: true, data: record };
  } catch (error) {
    // Let unexpected errors propagate — caught by global handler
    throw error;
  }
}
```

**Rules:**
- Return `ServiceResult<T>`, never throw for business logic errors
- Only throw for unexpected errors (DB connection failures, etc.)
- Always set `organizationId`, `entityId`, `createdBy`, `updatedBy` from context
- Check for conflicts before insert when uniqueness matters

---

## 3. API Route Handler with Full Middleware

```typescript
// apps/web/app/api/v1/accounts/route.ts

import { NextRequest, NextResponse } from 'next/server';
import { withEntityContext } from '@/lib/auth/middleware';
import { withRateLimit } from '@/lib/middleware/rate-limit';
import { accountFilterSchema, createAccountSchema } from '@multi-entity-os/validators';
import { accountService } from '@/lib/services/accounting.service';
import { auditService } from '@/lib/services/audit.service';
import type { ApiResponse, EntityContext } from '@multi-entity-os/types';

export const GET = withEntityContext(
  withRateLimit(async (req: NextRequest, ctx: EntityContext) => {
    const params = Object.fromEntries(req.nextUrl.searchParams);
    const filters = accountFilterSchema.parse(params);
    const { data, total } = await accountService.list(ctx, filters);

    return NextResponse.json<ApiResponse>({
      data,
      error: null,
      meta: {
        page: filters.page,
        pageSize: filters.pageSize,
        total,
        totalPages: Math.ceil(total / filters.pageSize),
      },
    });
  }),
  { permissions: ['accounts:read'] }
);

export const POST = withEntityContext(
  withRateLimit(async (req: NextRequest, ctx: EntityContext) => {
    const body = await req.json();
    const input = createAccountSchema.parse(body);
    const result = await accountService.create(ctx, input);

    if (!result.success) {
      return NextResponse.json<ApiResponse>(
        { data: null, error: { code: result.error.code, message: result.error.message }, meta: null },
        { status: result.error.statusCode }
      );
    }

    await auditService.log(ctx, {
      action: 'create',
      resourceType: 'account',
      resourceId: result.data.id,
    });

    return NextResponse.json<ApiResponse>(
      { data: result.data, error: null, meta: null },
      { status: 201 }
    );
  }),
  { permissions: ['accounts:write'] }
);
```

**Rules:**
- Middleware order: `withEntityContext` (outer) → `withRateLimit` (inner) → handler
- Parse searchParams with Zod for GET, parse `req.json()` with Zod for POST/PATCH
- ServiceResult errors mapped to ApiResponse errors — don't leak internal details
- Audit log on every mutation (create, update, delete)
- Always specify the correct HTTP status code

---

## 4. Zod Schema with Pagination Filters

```typescript
// packages/validators/src/accounts.ts

import { z } from 'zod';

// Base filter schema — reuse for every module
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.string().default('created_at'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

// Module-specific filters extend pagination
export const accountFilterSchema = paginationSchema.extend({
  search: z.string().optional(),
  accountType: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']).optional(),
  isHeader: z.coerce.boolean().optional(),
});

// Create schema — what the client sends
export const createAccountSchema = z.object({
  accountNumber: z.string().min(1).max(20),
  name: z.string().min(1).max(200),
  accountType: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']),
  parentId: z.string().uuid().optional(),
  description: z.string().max(1000).optional(),
  currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF']).default('USD'),
});

// Update schema — partial of create, minus immutable fields
export const updateAccountSchema = createAccountSchema
  .omit({ accountNumber: true })  // Can't change account number after creation
  .partial();

// Infer types from schemas
export type AccountFilters = z.infer<typeof accountFilterSchema>;
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;
```

**Rules:**
- Every module extends `paginationSchema` for its filter schema
- `z.coerce` on numeric/boolean fields that arrive as URL search params (strings)
- Create schemas define required fields; update schemas are `.partial()` of create
- Immutable fields (account_number, entry_number, etc.) excluded from update schema via `.omit()`
- Types always inferred from schemas, never defined separately

---

## 5. Server Component Data Fetching Page

```typescript
// apps/web/app/(dashboard)/accounting/page.tsx

import { getEntityContext } from '@/lib/auth/server';
import { accountService } from '@/lib/services/accounting.service';
import { AccountList } from '@/components/modules/accounting/account-list';
import { accountFilterSchema } from '@multi-entity-os/validators';

interface Props {
  searchParams: Promise<Record<string, string>>;
}

export default async function AccountsPage({ searchParams }: Props) {
  const ctx = await getEntityContext();  // Reads from cookies, throws if invalid
  const params = await searchParams;
  const filters = accountFilterSchema.parse(params);
  const { data, total } = await accountService.list(ctx, filters);

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Chart of Accounts</h1>
      <AccountList
        accounts={data}
        total={total}
        filters={filters}
      />
    </div>
  );
}
```

**Rules:**
- Server Components fetch data directly — no `useEffect`, no `fetch` calls
- `getEntityContext()` is the server-side equivalent of the middleware chain
- Search params parsed with Zod before passing to service
- Data passed as props to client components that handle interactivity

---

## 6. Client Component Form with Validation

```typescript
// apps/web/components/modules/accounting/account-form.tsx
'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createAccountSchema, type CreateAccountInput } from '@multi-entity-os/validators';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

export function AccountForm() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const form = useForm<CreateAccountInput>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: {
      accountNumber: '',
      name: '',
      accountType: 'asset',
      currency: 'USD',
    },
  });

  const mutation = useMutation({
    mutationFn: async (data: CreateAccountInput) => {
      const res = await fetch('/api/v1/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const json = await res.json();
      if (json.error) throw new Error(json.error.message);
      return json.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      router.push('/accounting');
    },
  });

  return (
    <form onSubmit={form.handleSubmit((data) => mutation.mutate(data))}>
      {/* Form fields using form.register() */}
      {/* Error display using form.formState.errors */}
      {/* Submit button with mutation.isPending state */}
    </form>
  );
}
```

**Rules:**
- `'use client'` at the top — forms are always client components
- Zod resolver ensures client-side validation matches server-side
- `useMutation` for submissions, not raw `fetch` — handles loading/error states
- `invalidateQueries` after success to refresh server component data
- `router.push` to navigate after successful creation

---

## 7. Soft Delete with Filtered Queries

```typescript
// In every service that does soft delete:

async function softDelete(ctx: EntityContext, id: string): Promise<ServiceResult<void>> {
  const [existing] = await db
    .select({ id: table.id })
    .from(table)
    .where(
      and(
        eq(table.id, id),
        eq(table.organizationId, ctx.organizationId),
        eq(table.entityId, ctx.entityId),
        isNull(table.deletedAt)  // Can't delete already-deleted
      )
    )
    .limit(1);

  if (!existing) {
    return { success: false, error: AppError.notFound('Record', id) };
  }

  await db
    .update(table)
    .set({
      deletedAt: new Date(),
      updatedBy: ctx.userId,
    })
    .where(eq(table.id, id));

  return { success: true, data: undefined };
}
```

**Rules:**
- Never use `DELETE FROM` — always `UPDATE SET deleted_at = NOW()`
- Check `isNull(deletedAt)` before soft-deleting to avoid double-delete
- Verify `organizationId` + `entityId` ownership before deleting
- Set `updatedBy` to track who deleted

---

## 8. Audit Logging on Mutations

```typescript
// After every create/update/delete in an API route:

await auditService.log(ctx, {
  action: 'create',          // 'create' | 'update' | 'delete' | 'post' | 'void'
  resourceType: 'account',   // table name, singular
  resourceId: record.id,
  changes: {                 // Only for updates
    before: { name: 'Old Name' },
    after: { name: 'New Name' },
  },
});
```

**Rules:**
- Every mutation gets an audit log entry — no exceptions
- `changes` field only populated for updates, shows diff
- `resourceType` is the singular table name: 'account', 'journal_entry', 'document'
- Audit logging never throws — wrap in try/catch, log failure, but don't block the response

---

## 9. Cross-Stream API Call (Server-Side)

```typescript
// When one stream needs to call another stream's API (e.g., S5 creating a journal)

import { headers } from 'next/headers';

async function createJournalViaApi(ctx: EntityContext, journalData: unknown) {
  const headersList = await headers();
  const res = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/v1/journal-entries`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cookie': headersList.get('cookie') ?? '',         // Forward auth cookie
      'x-entity-id': ctx.entityId,                       // Forward entity context
    },
    body: JSON.stringify(journalData),
  });

  const json = await res.json();
  if (json.error) {
    throw new AppError(json.error.code, json.error.message, res.status);
  }
  return json.data;
}
```

**Rules:**
- Forward cookies and entity header to preserve auth + context
- Use `NEXT_PUBLIC_APP_URL` for the base URL
- Parse the standard `ApiResponse` envelope
- Throw `AppError` on failure so the calling service's error handling catches it

---

## 10. Money Handling

```typescript
// NEVER do this:
const total = price * quantity;  // JavaScript float math — WRONG

// ALWAYS do this:
// Option A: Calculate in PostgreSQL
const result = await db.execute(sql`
  SELECT SUM(amount) as total
  FROM journal_lines
  WHERE journal_entry_id = ${entryId}
`);

// Option B: Use Decimal.js on the client
import Decimal from 'decimal.js';
const total = new Decimal(price).mul(quantity).toFixed(4);

// In API responses, money is always a string:
{
  "amount": "1250.5000",  // String, not number
  "currency": "USD"
}

// In Zod schemas:
const moneySchema = z.string().regex(/^\d+\.\d{4}$/, 'Must be a decimal with 4 places');
// OR for input that might come as a number:
const moneyInputSchema = z.union([z.string(), z.number()]).transform(v =>
  new Decimal(v).toFixed(4)
);
```

---

## 11. Date/Time Handling

```typescript
// Store: Always TIMESTAMPTZ in PostgreSQL (UTC)
// Transport: Always ISO 8601 strings in API responses
// Display: Always format to user's timezone in the UI

// In Zod:
const dateSchema = z.string().datetime();  // ISO 8601
const dateOnlySchema = z.string().date();  // YYYY-MM-DD

// In services — use Date objects, let Drizzle handle conversion:
createdAt: new Date(),

// In UI — format for display:
import { formatInTimeZone } from 'date-fns-tz';
const display = formatInTimeZone(date, userTimezone, 'MMM d, yyyy h:mm a');
```

---

## 12. Error Boundary Component

```typescript
// apps/web/components/shared/error-boundary.tsx
'use client';

import { useEffect } from 'react';

export default function ModuleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log to error reporting service
    console.error('Module error:', error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center p-12">
      <h2 className="text-lg font-semibold mb-2">Something went wrong</h2>
      <p className="text-muted-foreground mb-4">
        {error.message || 'An unexpected error occurred'}
      </p>
      <button
        onClick={reset}
        className="px-4 py-2 bg-primary text-primary-foreground rounded-md"
      >
        Try again
      </button>
    </div>
  );
}

// Place as error.tsx in each module's route folder:
// apps/web/app/(dashboard)/accounting/error.tsx
// apps/web/app/(dashboard)/banking/error.tsx
// etc.
```

---

## 13. Database Transaction (Atomic Mutations)

```typescript
// When creating records with related children (e.g., journal entry + lines)
// ALWAYS use a database transaction to prevent partial writes.

import { db } from '@/lib/db/client';
import { journalEntries, journalLines } from '@multi-entity-os/db/schema';
import type { EntityContext } from '@multi-entity-os/types';
import type { CreateJournalEntryInput } from '@multi-entity-os/validators';

async function createWithLines(
  ctx: EntityContext,
  input: CreateJournalEntryInput
): Promise<ServiceResult<JournalEntryWithLines>> {
  try {
    const result = await db.transaction(async (tx) => {
      // Insert header
      const [entry] = await tx
        .insert(journalEntries)
        .values({
          organizationId: ctx.organizationId,
          entityId: ctx.entityId,
          fiscalPeriodId: input.fiscalPeriodId,
          entryDate: input.entryDate,
          description: input.description,
          status: 'draft',
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      // Insert all lines in a single batch
      const lines = await tx
        .insert(journalLines)
        .values(
          input.lines.map((line, index) => ({
            organizationId: ctx.organizationId,
            journalEntryId: entry.id,
            accountId: line.accountId,
            debit: line.debit ?? '0.0000',
            credit: line.credit ?? '0.0000',
            description: line.description,
            lineOrder: index + 1,
          }))
        )
        .returning();

      return { ...entry, lines };
    });

    return { success: true, data: result };
  } catch (error) {
    // Transaction auto-rolls back on throw
    throw error;
  }
}
```

**Rules:**
- Any operation that creates/modifies parent + child records MUST use `db.transaction()`
- Transaction auto-rolls back if any statement throws
- Never nest transactions — pass the `tx` object to helper functions
- Keep transactions short — no external API calls inside a transaction
- Use this for: journal entries + lines, payroll runs + items, bank reconciliations + matched items

---

## 14. Optimistic Locking (Concurrent Edit Safety)

```typescript
// Prevent silent overwrites when two users edit the same record simultaneously

async function update(
  ctx: EntityContext,
  id: string,
  input: UpdateEntityInput,
  expectedVersion: number
): Promise<ServiceResult<Entity>> {
  const [updated] = await db
    .update(entities)
    .set({
      ...input,
      version: expectedVersion + 1,
      updatedBy: ctx.userId,
    })
    .where(
      and(
        eq(entities.id, id),
        eq(entities.organizationId, ctx.organizationId),
        eq(entities.entityId, ctx.entityId),
        eq(entities.version, expectedVersion),   // <-- THE KEY LINE
        isNull(entities.deletedAt)
      )
    )
    .returning();

  if (!updated) {
    return {
      success: false,
      error: AppError.conflict(
        'This record has been modified by another user. Please refresh and try again.'
      ),
    };
  }

  return { success: true, data: updated };
}
```

**Rules:**
- Tables with concurrent editing add `version INTEGER NOT NULL DEFAULT 1`
- Client sends `version` with every update request (from the last read)
- WHERE clause includes `version = expectedVersion`
- On mismatch (returns 0 rows), return a 409 Conflict, NOT a 404
- Apply to: entities, accounts, journal_entries (draft only), people, documents, compliance_filings

---

## 15. Idempotency Key (Financial Operation Safety)

```typescript
// Prevent duplicate financial operations from network retries

import { redis } from '@/lib/cache/client';

const IDEMPOTENCY_TTL = 24 * 60 * 60; // 24 hours

async function withIdempotency(
  req: NextRequest,
  ctx: EntityContext,
  handler: () => Promise<NextResponse>
): Promise<NextResponse> {
  const key = req.headers.get('idempotency-key');
  if (!key) return handler(); // No key = no idempotency (non-financial endpoints)

  const cacheKey = `idem:${ctx.organizationId}:${key}`;
  const cached = await redis.get(cacheKey);

  if (cached) {
    const { status, body } = JSON.parse(cached);
    return NextResponse.json(body, { status });
  }

  const response = await handler();
  const body = await response.clone().json();

  await redis.set(
    cacheKey,
    JSON.stringify({ status: response.status, body }),
    'EX',
    IDEMPOTENCY_TTL
  );

  return response;
}
```

**Rules:**
- Required on: journal entry creation, payment processing, intercompany transactions
- Client generates UUID as idempotency key, sends in `Idempotency-Key` header
- Server caches response for 24 hours keyed by org + idempotency key
- Duplicate request returns the EXACT same response (status + body)
- Never use for GET requests — only POST/PATCH/DELETE mutations

---

## 16. Redis Cache-Aside Pattern

```typescript
// Standard caching pattern for expensive queries

import { redis } from '@/lib/cache/client';

async function getCachedOrFetch<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  // Check cache
  const cached = await redis.get(key);
  if (cached) return JSON.parse(cached) as T;

  // Cache miss — fetch from DB
  const data = await fetcher();

  // Populate cache (don't await — fire and forget)
  redis.set(key, JSON.stringify(data), 'EX', ttlSeconds).catch(() => {
    // Cache write failure is non-fatal — log but don't throw
    console.warn(`Cache write failed for key: ${key}`);
  });

  return data;
}

// Usage in a service:
async function getAccountTree(ctx: EntityContext) {
  const cacheKey = `coa:${ctx.entityId}`;
  return getCachedOrFetch(cacheKey, 1800, () => {
    return db.select().from(accounts)
      .where(and(
        eq(accounts.organizationId, ctx.organizationId),
        eq(accounts.entityId, ctx.entityId),
        isNull(accounts.deletedAt)
      ))
      .orderBy(asc(accounts.accountNumber));
  });
}

// Invalidation on mutation:
async function invalidateAccountCache(ctx: EntityContext) {
  await redis.del(`coa:${ctx.entityId}`);
}
```

**Rules:**
- Cache on read, invalidate on write — never the reverse
- TTLs: entity context 5min, dashboard 5min, CoA 30min, plan limits 1hr
- Cache failures are non-fatal — the system works without cache (just slower)
- Always namespace cache keys: `{module}:{entityId}:{specifics}`
- Never cache user-specific data with entity-level keys (data leakage risk)

---

## 17. Webhook Handler with Signature Verification

```typescript
// Verified webhook handler for Clerk (or any webhook provider using Svix)

import { Webhook } from 'svix';
import { headers } from 'next/headers';
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    throw new Error('CLERK_WEBHOOK_SECRET is not set');
  }

  // Get Svix headers
  const headerPayload = await headers();
  const svixId = headerPayload.get('svix-id');
  const svixTimestamp = headerPayload.get('svix-timestamp');
  const svixSignature = headerPayload.get('svix-signature');

  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json(
      { error: 'Missing Svix headers' },
      { status: 400 }
    );
  }

  // Verify signature
  const body = await req.text();
  const wh = new Webhook(WEBHOOK_SECRET);
  let event: any;

  try {
    event = wh.verify(body, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    });
  } catch (err) {
    console.error('Webhook verification failed:', err);
    return NextResponse.json(
      { error: 'Webhook verification failed' },
      { status: 401 }
    );
  }

  // Handle event
  switch (event.type) {
    case 'user.created':
      await syncUser(event.data);
      break;
    case 'organization.created':
      await syncOrganization(event.data);
      break;
    // ... more cases
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
```

**Rules:**
- ALWAYS verify webhook signatures before processing — never trust the payload blindly
- Use `req.text()` not `req.json()` — signature verification needs the raw body
- Return 200 quickly — process heavy work async if needed
- Log failed verifications for security monitoring
- Apply to: Clerk webhooks, Stripe webhooks, Plaid webhooks

---

## 18. Retry with Exponential Backoff (External Service Calls)

```typescript
// For calling external APIs that may temporarily fail (Plaid, Stripe, Resend)

interface RetryOptions {
  maxRetries: number;
  baseDelay: number;      // ms
  maxDelay: number;       // ms
  retryableErrors: string[];
}

const DEFAULT_OPTIONS: RetryOptions = {
  maxRetries: 3,
  baseDelay: 1000,
  maxDelay: 10000,
  retryableErrors: ['ECONNRESET', 'ETIMEDOUT', 'RATE_LIMIT', '503', '429'],
};

async function withRetry<T>(
  fn: () => Promise<T>,
  options: Partial<RetryOptions> = {}
): Promise<T> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  let lastError: Error;

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      const isRetryable = opts.retryableErrors.some(
        (e) => lastError.message.includes(e) || lastError.name.includes(e)
      );

      if (!isRetryable || attempt === opts.maxRetries) throw lastError;

      // Exponential backoff with jitter
      const delay = Math.min(
        opts.baseDelay * Math.pow(2, attempt) + Math.random() * 1000,
        opts.maxDelay
      );
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError!;
}

// Usage:
const transactions = await withRetry(
  () => plaidClient.transactionsGet({ access_token, start_date, end_date }),
  { maxRetries: 3, retryableErrors: ['RATE_LIMIT', 'INTERNAL_SERVER_ERROR'] }
);
```

**Rules:**
- NEVER retry inside a database transaction (the transaction will be held open)
- Always add jitter to prevent thundering herd
- Cap max delay to prevent infinite waits
- Log each retry attempt for debugging
- Retryable: network errors, rate limits, 503/429
- NOT retryable: 400 (bad request), 401 (auth), 404 (not found), 422 (validation)

---

## 19. EIN/Tax ID Encryption

```typescript
// Encrypt sensitive identifiers at rest — EINs, SSNs, tax IDs

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY = Buffer.from(process.env.EIN_ENCRYPTION_KEY!, 'hex'); // 32 bytes

function encrypt(plaintext: string): { encrypted: Buffer; iv: Buffer; tag: Buffer } {
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGORITHM, KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { encrypted, iv, tag };
}

function decrypt(encrypted: Buffer, iv: Buffer, tag: Buffer): string {
  const decipher = createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

// In entity service:
function prepareEinForStorage(ein: string) {
  const { encrypted, iv, tag } = encrypt(ein);
  return {
    einEncrypted: Buffer.concat([iv, tag, encrypted]), // Pack iv+tag+data
    einLast4: ein.replace(/-/g, '').slice(-4),         // "XX-XXX1234" → "1234"
  };
}

function decryptEin(einEncrypted: Buffer): string {
  const iv = einEncrypted.subarray(0, 16);
  const tag = einEncrypted.subarray(16, 32);
  const encrypted = einEncrypted.subarray(32);
  return decrypt(encrypted, iv, tag);
}
```

**Rules:**
- NEVER store EINs, SSNs, or tax IDs in plaintext
- Store `ein_last4` for display purposes ("Entity ending in 1234")
- Decrypt only when explicitly needed (admin view, filing submission)
- Key stored in environment variable, rotated periodically
- Use AES-256-GCM (authenticated encryption — prevents tampering)
- Never log the decrypted value

---

## Adding New Patterns

When you discover a reusable pattern during development:

1. Check if a pattern already exists here — don't create duplicates
2. Add the pattern with a clear example showing the EXACT code to copy
3. Add it to the Pattern Index at the top
4. Note which stream discovered it and when

Format: code that can be copied verbatim, with rules that explain why.
