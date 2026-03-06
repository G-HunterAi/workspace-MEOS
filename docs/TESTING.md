# TESTING.md — Testing Patterns & Standards

> Concrete patterns for testing Multi-Entity OS. Don't improvise test setup —
> copy these patterns exactly so all streams produce consistent, composable tests.

---

## Testing Stack

| Tool        | Purpose                              | Config                     |
|-------------|--------------------------------------|----------------------------|
| Vitest      | Unit + integration tests             | `vitest.config.ts`         |
| Playwright  | E2E browser tests                    | `playwright.config.ts`     |
| Test DB     | Isolated PostgreSQL for integration  | Docker, seeded per suite   |
| MSW         | Mock external APIs (Clerk, Plaid)    | `tests/mocks/handlers.ts`  |

---

## Test File Location & Naming

```
# Unit tests — co-located with source
lib/services/accounting.service.ts
lib/services/accounting.service.test.ts       ← Vitest unit test

# API integration tests — co-located with routes
app/api/v1/accounts/route.ts
app/api/v1/accounts/route.test.ts             ← Vitest integration test

# E2E tests — in dedicated folder
tests/e2e/
  accounting/journal-entry-flow.spec.ts       ← Playwright E2E
  auth/login-flow.spec.ts
  entities/entity-switching.spec.ts
```

---

## Test Database Setup

Every integration test suite gets a clean database. Never share state between test files.

```typescript
// tests/helpers/test-db.ts

import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as schema from '@multi-entity-os/db/schema';

const TEST_DB_URL = process.env.TEST_DATABASE_URL
  ?? 'postgresql://postgres:postgres@localhost:5432/multi_entity_os_test';

let pool: Pool;
let testDb: ReturnType<typeof drizzle>;

export async function setupTestDb() {
  pool = new Pool({ connectionString: TEST_DB_URL });
  testDb = drizzle(pool, { schema });

  // Run all migrations
  await migrate(testDb, { migrationsFolder: './database/migrations' });

  return testDb;
}

export async function teardownTestDb() {
  // Truncate all tables (faster than dropping/recreating)
  await pool.query(`
    DO $$ DECLARE
      r RECORD;
    BEGIN
      FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
        EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
    END $$;
  `);
  await pool.end();
}

export function getTestDb() {
  return testDb;
}
```

---

## Seed Helpers — The Most Important Section

Every test that touches the database needs an org, entity, and user. These helpers
create them consistently.

```typescript
// tests/helpers/seed.ts

import { db } from './test-db';
import {
  organizations, users, orgMemberships, entities, entityMemberships, accounts
} from '@multi-entity-os/db/schema';
import type { EntityContext } from '@multi-entity-os/types';

// ── Seed an organization ──

export async function seedOrganization(overrides: Partial<typeof organizations.$inferInsert> = {}) {
  const [org] = await db
    .insert(organizations)
    .values({
      clerkOrgId: `org_test_${crypto.randomUUID().slice(0, 8)}`,
      name: 'Test Organization',
      slug: `test-org-${crypto.randomUUID().slice(0, 8)}`,
      ...overrides,
    })
    .returning();
  return org;
}

// ── Seed a user ──

export async function seedUser(overrides: Partial<typeof users.$inferInsert> = {}) {
  const [user] = await db
    .insert(users)
    .values({
      clerkUserId: `user_test_${crypto.randomUUID().slice(0, 8)}`,
      email: `test-${crypto.randomUUID().slice(0, 8)}@example.com`,
      fullName: 'Test User',
      ...overrides,
    })
    .returning();
  return user;
}

// ── Seed an entity ──

export async function seedEntity(
  orgId: string,
  userId: string,
  overrides: Partial<typeof entities.$inferInsert> = {}
) {
  const [entity] = await db
    .insert(entities)
    .values({
      organizationId: orgId,
      name: 'Test LLC',
      legalName: 'Test LLC Inc.',
      entityType: 'llc',
      jurisdiction: 'DE',
      createdBy: userId,
      updatedBy: userId,
      ...overrides,
    })
    .returning();
  return entity;
}

// ── Seed memberships ──

export async function seedOrgMembership(orgId: string, userId: string, role: 'owner' | 'admin' | 'member' | 'viewer' = 'owner') {
  const [membership] = await db
    .insert(orgMemberships)
    .values({ organizationId: orgId, userId, role })
    .returning();
  return membership;
}

export async function seedEntityMembership(orgId: string, entityId: string, userId: string, role = 'entity_admin') {
  const [membership] = await db
    .insert(entityMemberships)
    .values({ organizationId: orgId, entityId, userId, role })
    .returning();
  return membership;
}

// ── The Big One: Seed a complete test environment ──

export async function seedFullContext(): Promise<{
  org: typeof organizations.$inferSelect;
  user: typeof users.$inferSelect;
  entity: typeof entities.$inferSelect;
  ctx: EntityContext;
}> {
  const org = await seedOrganization();
  const user = await seedUser();
  await seedOrgMembership(org.id, user.id, 'owner');
  const entity = await seedEntity(org.id, user.id);
  await seedEntityMembership(org.id, entity.id, user.id, 'entity_admin');

  const ctx: EntityContext = {
    organizationId: org.id,
    entityId: entity.id,
    userId: user.id,
    orgRole: 'owner',
    entityRole: 'entity_admin',
    permissions: [
      'entities:read', 'entities:write', 'entities:delete',
      'accounts:read', 'accounts:write',
      'journals:read', 'journals:write', 'journals:post', 'journals:void',
      'documents:read', 'documents:write', 'documents:delete',
      'compliance:read', 'compliance:write',
      'people:read', 'people:write', 'people:delete',
      'banking:read', 'banking:write', 'banking:reconcile',
      'reports:read', 'reports:write', 'reports:export',
      'intercompany:read', 'intercompany:write', 'intercompany:eliminate',
      'admin:read', 'admin:write',
    ],
    entity: entity as any,
  };

  return { org, user, entity, ctx };
}

// ── Seed a second entity (for intercompany / isolation tests) ──

export async function seedSecondEntity(orgId: string, userId: string) {
  const entity = await seedEntity(orgId, userId, {
    name: 'Second Entity LLC',
    legalName: 'Second Entity LLC Inc.',
    entityType: 'c_corp',
    jurisdiction: 'CA',
  });
  await seedEntityMembership(orgId, entity.id, userId, 'entity_admin');
  return entity;
}

// ── Seed a second org (for tenant isolation tests) ──

export async function seedSecondOrg() {
  const org = await seedOrganization({ name: 'Other Organization' });
  const user = await seedUser({ fullName: 'Other User' });
  await seedOrgMembership(org.id, user.id, 'owner');
  const entity = await seedEntity(org.id, user.id);
  await seedEntityMembership(org.id, entity.id, user.id, 'entity_admin');
  return { org, user, entity };
}
```

---

## Unit Test Pattern — Service Layer

```typescript
// lib/services/accounting.service.test.ts

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestDb, teardownTestDb, getTestDb } from '@/tests/helpers/test-db';
import { seedFullContext, seedSecondOrg } from '@/tests/helpers/seed';
import { accountService } from './accounting.service';

describe('accountService', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  // Fresh data for each test
  let ctx: Awaited<ReturnType<typeof seedFullContext>>['ctx'];
  let org: Awaited<ReturnType<typeof seedFullContext>>['org'];

  beforeEach(async () => {
    // Truncate between tests for isolation
    const db = getTestDb();
    await db.execute(sql`TRUNCATE accounts CASCADE`);

    const seeded = await seedFullContext();
    ctx = seeded.ctx;
    org = seeded.org;
  });

  describe('create', () => {
    it('creates an account with correct entity scoping', async () => {
      const result = await accountService.create(ctx, {
        accountNumber: '1000',
        name: 'Cash',
        accountType: 'asset',
        currency: 'USD',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.organizationId).toBe(ctx.organizationId);
        expect(result.data.entityId).toBe(ctx.entityId);
        expect(result.data.createdBy).toBe(ctx.userId);
        expect(result.data.accountNumber).toBe('1000');
      }
    });

    it('rejects duplicate account numbers within same entity', async () => {
      await accountService.create(ctx, {
        accountNumber: '1000',
        name: 'Cash',
        accountType: 'asset',
      });

      const result = await accountService.create(ctx, {
        accountNumber: '1000',
        name: 'Cash Duplicate',
        accountType: 'asset',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.code).toBe('CONFLICT');
      }
    });

    it('allows same account number in different entities', async () => {
      // Create in first entity
      await accountService.create(ctx, {
        accountNumber: '1000',
        name: 'Cash',
        accountType: 'asset',
      });

      // Create in second entity (same org, different entity)
      const secondEntity = await seedSecondEntity(ctx.organizationId, ctx.userId);
      const ctx2 = { ...ctx, entityId: secondEntity.id, entity: secondEntity as any };

      const result = await accountService.create(ctx2, {
        accountNumber: '1000',
        name: 'Cash',
        accountType: 'asset',
      });

      expect(result.success).toBe(true);
    });
  });

  describe('list', () => {
    it('only returns accounts for the current entity', async () => {
      // Create account in entity 1
      await accountService.create(ctx, {
        accountNumber: '1000',
        name: 'Entity 1 Cash',
        accountType: 'asset',
      });

      // Create account in entity 2
      const secondEntity = await seedSecondEntity(ctx.organizationId, ctx.userId);
      const ctx2 = { ...ctx, entityId: secondEntity.id, entity: secondEntity as any };
      await accountService.create(ctx2, {
        accountNumber: '2000',
        name: 'Entity 2 Cash',
        accountType: 'asset',
      });

      // List for entity 1 — should NOT see entity 2's account
      const { data, total } = await accountService.list(ctx, {
        page: 1,
        pageSize: 25,
        sort: 'created_at',
        order: 'desc',
      });

      expect(total).toBe(1);
      expect(data[0].name).toBe('Entity 1 Cash');
    });
  });
});
```

---

## Tenant Isolation Test — CRITICAL

**Every stream must include this test for every list/get endpoint.**

```typescript
// tests/isolation/tenant-isolation.test.ts

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setupTestDb, teardownTestDb } from '@/tests/helpers/test-db';
import { seedFullContext, seedSecondOrg } from '@/tests/helpers/seed';

describe('Tenant Isolation', () => {
  beforeAll(async () => { await setupTestDb(); });
  afterAll(async () => { await teardownTestDb(); });

  it('Org A cannot see Org B data', async () => {
    // Seed two completely separate organizations
    const orgA = await seedFullContext();
    const orgB = await seedSecondOrg();

    // Create a record in Org B
    await accountService.create(
      { ...orgB, /* ... build ctx for org B */ } as EntityContext,
      { accountNumber: '9999', name: 'Secret Account', accountType: 'asset' }
    );

    // Try to list accounts as Org A — MUST NOT see Org B's account
    const { data, total } = await accountService.list(orgA.ctx, {
      page: 1, pageSize: 100, sort: 'created_at', order: 'desc',
    });

    expect(total).toBe(0);
    expect(data.find(a => a.name === 'Secret Account')).toBeUndefined();
  });

  it('Org A cannot access Org B record by ID', async () => {
    const orgA = await seedFullContext();
    const orgBSetup = await seedSecondOrg();

    // Create record in Org B, get its ID
    // Try to getById as Org A — MUST return not found
    const result = await accountService.getById(orgA.ctx, 'some-org-b-record-id');
    expect(result.success).toBe(false);
  });
});
```

---

## API Integration Test Pattern

```typescript
// app/api/v1/accounts/route.test.ts

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';
import { setupTestDb, teardownTestDb } from '@/tests/helpers/test-db';
import { seedFullContext } from '@/tests/helpers/seed';

// Mock the auth middleware to inject our test context
vi.mock('@/lib/auth/middleware', () => ({
  withEntityContext: (handler: Function, opts: any) => {
    return async (req: NextRequest) => {
      const { ctx } = await seedFullContext();
      return handler(req, ctx, { params: Promise.resolve({}) });
    };
  },
}));

vi.mock('@/lib/middleware/rate-limit', () => ({
  withRateLimit: (handler: Function) => handler,
}));

describe('GET /api/v1/accounts', () => {
  beforeAll(async () => { await setupTestDb(); });
  afterAll(async () => { await teardownTestDb(); });

  it('returns paginated accounts in standard envelope', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/accounts?page=1&pageSize=10');
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toHaveProperty('data');
    expect(json).toHaveProperty('error', null);
    expect(json).toHaveProperty('meta');
    expect(json.meta).toHaveProperty('page', 1);
    expect(json.meta).toHaveProperty('pageSize', 10);
    expect(json.meta).toHaveProperty('total');
    expect(json.meta).toHaveProperty('totalPages');
  });

  it('returns 400 for invalid query params', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/accounts?page=-1');
    const res = await GET(req);

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).not.toBeNull();
    expect(json.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/v1/accounts', () => {
  it('creates account and returns 201', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/accounts', {
      method: 'POST',
      body: JSON.stringify({
        accountNumber: '1000',
        name: 'Cash',
        accountType: 'asset',
      }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.data.accountNumber).toBe('1000');
    expect(json.error).toBeNull();
  });

  it('returns 400 for missing required fields', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/accounts', {
      method: 'POST',
      body: JSON.stringify({ name: 'No Account Number' }),
    });
    const res = await POST(req);

    expect(res.status).toBe(400);
  });
});
```

---

## E2E Test Pattern — Playwright

```typescript
// tests/e2e/accounting/journal-entry-flow.spec.ts

import { test, expect } from '@playwright/test';

test.describe('Journal Entry Flow', () => {
  test.beforeEach(async ({ page }) => {
    // Sign in via Clerk test mode
    await page.goto('/sign-in');
    await page.fill('[name="email"]', 'test@example.com');
    await page.fill('[name="password"]', 'TestPassword123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('/');  // Dashboard

    // Select test entity
    await page.click('[data-testid="entity-selector"]');
    await page.click('[data-testid="entity-option-test-llc"]');
  });

  test('create, post, and view journal entry', async ({ page }) => {
    // Navigate to journal entries
    await page.click('a[href="/accounting"]');
    await page.click('a[href="/accounting/journal-entries"]');

    // Create new entry
    await page.click('button:has-text("New Entry")');
    await page.fill('[name="description"]', 'Test journal entry');
    await page.fill('[name="entryDate"]', '2026-01-15');

    // Add debit line
    await page.click('button:has-text("Add Line")');
    await page.selectOption('[name="lines.0.account"]', { label: '1000 - Cash' });
    await page.fill('[name="lines.0.debit"]', '1000.00');

    // Add credit line
    await page.click('button:has-text("Add Line")');
    await page.selectOption('[name="lines.1.account"]', { label: '3000 - Revenue' });
    await page.fill('[name="lines.1.credit"]', '1000.00');

    // Save as draft
    await page.click('button:has-text("Save Draft")');
    await expect(page.locator('[data-testid="status-badge"]')).toContainText('Draft');

    // Post the entry
    await page.click('button:has-text("Post")');
    await page.click('button:has-text("Confirm")');  // Confirmation dialog
    await expect(page.locator('[data-testid="status-badge"]')).toContainText('Posted');

    // Verify it appears in the journal list
    await page.click('a[href="/accounting/journal-entries"]');
    await expect(page.locator('table')).toContainText('Test journal entry');
  });

  test('prevents posting unbalanced entry', async ({ page }) => {
    await page.click('a[href="/accounting/journal-entries/new"]');
    await page.fill('[name="description"]', 'Unbalanced entry');

    // Add only a debit line (no matching credit)
    await page.click('button:has-text("Add Line")');
    await page.selectOption('[name="lines.0.account"]', { label: '1000 - Cash' });
    await page.fill('[name="lines.0.debit"]', '500.00');

    await page.click('button:has-text("Save Draft")');
    await page.click('button:has-text("Post")');

    // Should show error
    await expect(page.locator('[role="alert"]')).toContainText('unbalanced');
  });
});
```

---

## Coverage Requirements

| Layer        | Minimum | Target | Notes                                   |
|--------------|---------|--------|-----------------------------------------|
| Services     | 80%     | 90%    | Business logic is the highest priority  |
| Validators   | 95%     | 100%   | Every edge case matters                 |
| API Routes   | 70%     | 85%    | Happy path + error cases                |
| Components   | 50%     | 70%    | Focus on interactive components         |
| E2E          | —       | —      | Cover all critical user flows (10-15)   |

Run coverage: `pnpm vitest run --coverage`

---

## Financial Assertion Helpers

Accounting tests need specialized assertion helpers. Add these to `tests/helpers/financial.ts`:

```typescript
// tests/helpers/financial.ts

import { db } from './test-db';
import { journalLines, accounts, journalEntries } from '@multi-entity-os/db/schema';
import { eq, and, isNull, sum } from 'drizzle-orm';
import type { EntityContext } from '@multi-entity-os/types';

// ── Assert trial balance (debits = credits across all accounts) ──

export async function assertTrialBalances(ctx: EntityContext) {
  const [result] = await db
    .select({
      totalDebits: sum(journalLines.debit),
      totalCredits: sum(journalLines.credit),
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
    .where(
      and(
        eq(journalEntries.organizationId, ctx.organizationId),
        eq(journalEntries.entityId, ctx.entityId),
        eq(journalEntries.status, 'posted'),
        isNull(journalEntries.deletedAt)
      )
    );

  expect(result.totalDebits).toBe(result.totalCredits);
}

// ── Seed a balanced, posted journal entry ──

export async function seedPostedJournal(
  ctx: EntityContext,
  debitAccountId: string,
  creditAccountId: string,
  amount: string,  // e.g., '1000.0000'
  description = 'Test journal entry'
) {
  return await db.transaction(async (tx) => {
    const [entry] = await tx
      .insert(journalEntries)
      .values({
        organizationId: ctx.organizationId,
        entityId: ctx.entityId,
        fiscalPeriodId: ctx.activeFiscalPeriodId, // Must be seeded first
        entryDate: new Date().toISOString().split('T')[0],
        description,
        status: 'posted',
        postedAt: new Date(),
        postedBy: ctx.userId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    await tx.insert(journalLines).values([
      {
        organizationId: ctx.organizationId,
        journalEntryId: entry.id,
        accountId: debitAccountId,
        debit: amount,
        credit: '0.0000',
        lineOrder: 1,
      },
      {
        organizationId: ctx.organizationId,
        journalEntryId: entry.id,
        accountId: creditAccountId,
        debit: '0.0000',
        credit: amount,
        lineOrder: 2,
      },
    ]);

    return entry;
  });
}

// ── Seed a standard chart of accounts ──

export async function seedStandardCoA(ctx: EntityContext) {
  const accountData = [
    { accountNumber: '1000', name: 'Cash', accountType: 'asset', subType: 'cash_and_equivalents' },
    { accountNumber: '1200', name: 'Accounts Receivable', accountType: 'asset', subType: 'accounts_receivable' },
    { accountNumber: '1500', name: 'Fixed Assets', accountType: 'asset', subType: 'fixed_asset' },
    { accountNumber: '1510', name: 'Accumulated Depreciation', accountType: 'asset', subType: 'accumulated_depreciation', isContra: true },
    { accountNumber: '2000', name: 'Accounts Payable', accountType: 'liability', subType: 'accounts_payable' },
    { accountNumber: '2100', name: 'Accrued Liabilities', accountType: 'liability', subType: 'accrued_liabilities' },
    { accountNumber: '3000', name: 'Common Stock', accountType: 'equity', subType: 'common_stock' },
    { accountNumber: '3100', name: 'Retained Earnings', accountType: 'equity', subType: 'retained_earnings' },
    { accountNumber: '4000', name: 'Revenue', accountType: 'revenue', subType: 'operating_revenue' },
    { accountNumber: '5000', name: 'Cost of Goods Sold', accountType: 'expense', subType: 'cost_of_goods_sold' },
    { accountNumber: '6000', name: 'Operating Expenses', accountType: 'expense', subType: 'operating_expense' },
    { accountNumber: '6100', name: 'Depreciation Expense', accountType: 'expense', subType: 'depreciation_expense' },
  ];

  const inserted = await db.insert(accounts).values(
    accountData.map(a => ({
      ...a,
      organizationId: ctx.organizationId,
      entityId: ctx.entityId,
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    }))
  ).returning();

  return inserted;
}

// ── Assert account balance ──

export async function assertAccountBalance(
  ctx: EntityContext,
  accountId: string,
  expectedBalance: string
) {
  const [result] = await db
    .select({
      debits: sum(journalLines.debit),
      credits: sum(journalLines.credit),
    })
    .from(journalLines)
    .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
    .where(
      and(
        eq(journalLines.accountId, accountId),
        eq(journalEntries.status, 'posted'),
        isNull(journalEntries.deletedAt)
      )
    );

  const balance = new Decimal(result.debits ?? '0').minus(result.credits ?? '0').toFixed(4);
  expect(balance).toBe(expectedBalance);
}
```

---

## Cross-Stream Contract Tests

When one stream consumes another stream's API, add a contract test to verify the interface hasn't changed:

```typescript
// tests/contracts/s5-consumes-s2-journal-api.test.ts
// Stream 5 (Banking) depends on Stream 2's journal entry API shape

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { setupTestDb, teardownTestDb } from '@/tests/helpers/test-db';
import { seedFullContext } from '@/tests/helpers/seed';
import { seedStandardCoA } from '@/tests/helpers/financial';

describe('Contract: S5 → S2 Journal Entry API', () => {
  beforeAll(async () => { await setupTestDb(); });
  afterAll(async () => { await teardownTestDb(); });

  it('POST /api/v1/journal-entries accepts the shape S5 sends', async () => {
    const { ctx } = await seedFullContext();
    const coa = await seedStandardCoA(ctx);

    // This is the EXACT shape that S5 (Banking) sends when creating
    // a journal entry from a bank transaction reconciliation
    const s5Payload = {
      entryDate: '2026-01-15',
      description: 'Bank transaction reconciliation',
      fiscalPeriodId: ctx.activeFiscalPeriodId,
      sourceType: 'bank_reconciliation',
      sourceId: 'some-reconciliation-id',
      lines: [
        { accountId: coa[0].id, debit: '500.0000', credit: '0.0000' },
        { accountId: coa[4].id, debit: '0.0000', credit: '500.0000' },
      ],
    };

    // Validate against the actual Zod schema
    const { createJournalEntrySchema } = await import('@multi-entity-os/validators');
    const result = createJournalEntrySchema.safeParse(s5Payload);
    expect(result.success).toBe(true);
  });

  it('response shape matches what S5 expects', async () => {
    // Verify the journal entry response has the fields S5 needs
    // to store the reference back (journal_entry_id on bank_transactions)
    const expectedFields = ['id', 'entryNumber', 'status', 'entryDate', 'lines'];
    // ... test implementation
  });
});
```

Add contract tests for every cross-stream dependency:
- `s5-consumes-s2-journal-api.test.ts` — Banking → Accounting
- `s6-consumes-s2-reports-api.test.ts` — Reporting → Accounting
- `s3-consumes-s1-notifications-api.test.ts` — Compliance → Foundation
- `s4-consumes-s3-documents-api.test.ts` — HR → Documents

---

## Multi-Tenant Load Test

```typescript
// tests/load/multi-tenant-isolation.k6.js
// Run with: k6 run tests/load/multi-tenant-isolation.k6.js

import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';

export const options = {
  scenarios: {
    concurrent_orgs: {
      executor: 'per-vu-iterations',
      vus: 100,           // 100 concurrent users
      iterations: 50,     // 50 requests each
      maxDuration: '5m',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<200'],     // 95% of requests under 200ms
    http_req_failed: ['rate<0.01'],       // Less than 1% failure rate
    'cross_tenant_leaks': ['count==0'],   // ZERO cross-tenant data leaks
  },
};

export default function () {
  // Each VU represents a different org
  const orgId = `org_${__VU}`;
  const entityId = `entity_${__VU}`;

  const res = http.get(`${__ENV.BASE_URL}/api/v1/accounts`, {
    headers: {
      Authorization: `Bearer ${getTokenForOrg(orgId)}`,
      'x-entity-id': entityId,
    },
  });

  check(res, {
    'status is 200': (r) => r.status === 200,
    'response has data': (r) => JSON.parse(r.body).data !== null,
    'no cross-tenant data': (r) => {
      const data = JSON.parse(r.body).data;
      return data.every(item => item.organizationId === orgId);
    },
  });

  sleep(0.1);
}
```

---

## Entity Type Diversity in Seeds

Tests should cover entity type-specific behavior. Add seed variants:

```typescript
// tests/helpers/seed.ts — additions

export async function seedEntityOfType(
  orgId: string,
  userId: string,
  type: 'llc' | 'c_corp' | 's_corp' | 'nonprofit' | 'trust'
) {
  const configs = {
    llc: { name: 'Test LLC', legalName: 'Test LLC', jurisdiction: 'DE', fiscalYearEnd: 12 },
    c_corp: { name: 'Test Corp', legalName: 'Test Corp Inc.', jurisdiction: 'DE', fiscalYearEnd: 12 },
    s_corp: { name: 'Test S-Corp', legalName: 'Test S-Corp Inc.', jurisdiction: 'NY', fiscalYearEnd: 3 },
    nonprofit: { name: 'Test Foundation', legalName: 'Test Foundation 501(c)(3)', jurisdiction: 'CA', fiscalYearEnd: 6 },
    trust: { name: 'Test Family Trust', legalName: 'The Test Family Trust', jurisdiction: 'NV', fiscalYearEnd: 12 },
  };

  return seedEntity(orgId, userId, { ...configs[type], entityType: type });
}
```

---

## What NOT to Test

- shadcn/ui components (tested upstream)
- Clerk auth flows (use test mode, mock in unit tests)
- Drizzle query generation (trust the ORM)
- Static server component rendering (test the data, not the JSX)
- Third-party API behavior (mock it, don't test it)
