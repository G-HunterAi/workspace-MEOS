import { db } from '@meos/db';
import { accounts, fiscalPeriods, journalEntries, journalLines } from '@meos/db/src/schema';
import { eq, and, isNull, ilike, sql, desc, asc, count, sum, inArray, gte, lte, or } from 'drizzle-orm';
import type { EntityContext } from '@meos/types';
import { type ServiceResult, AppError, ok, err } from '@meos/types';
import type {
  CreateAccountInput, UpdateAccountInput, AccountFilterInput,
  CreateFiscalPeriodInput, UpdateFiscalPeriodStatusInput, FiscalPeriodFilterInput,
  CreateJournalEntryInput, UpdateJournalEntryInput, JournalEntryFilterInput,
  PostJournalEntryInput, VoidJournalEntryInput,
  TrialBalanceParamsInput, GeneralLedgerParamsInput,
} from '@meos/validators';
import type { PaginationInput } from '@meos/validators';
import { auditService } from './audit.service';
import { deleteCache, cacheKeys } from '@/lib/utils/cache';
import { withServiceHandler } from './with-service-handler';
import { escapeIlike } from '@/lib/utils/sanitize';

// Infer the select types from the schema tables
type AccountRow = typeof accounts.$inferSelect;
type FiscalPeriodRow = typeof fiscalPeriods.$inferSelect;
type JournalEntryRow = typeof journalEntries.$inferSelect;
type JournalLineRow = typeof journalLines.$inferSelect;

// ── Report result types ──

interface TrialBalanceRow {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  normalBalance: string;
  debit: string;
  credit: string;
  balance: string;
}

interface GeneralLedgerRow {
  journalEntryId: string;
  entryNumber: string;
  date: string;
  description: string;
  debit: string;
  credit: string;
  runningBalance: string;
}

// ── Helper: determine normal balance from account type ──

function inferNormalBalance(accountType: string): 'debit' | 'credit' {
  if (accountType === 'asset' || accountType === 'expense') {
    return 'debit';
  }
  return 'credit';
}

// ── Helper: valid fiscal period status transitions ──

const PERIOD_STATUS_ORDER: Record<string, number> = {
  open: 0,
  closing: 1,
  closed: 2,
  locked: 3,
};

export const accountingService = {
  // ══════════════════════════════════════════════
  // ACCOUNT METHODS
  // ══════════════════════════════════════════════

  /**
   * List accounts for the current entity with filters and pagination.
   */
  async listAccounts(
    ctx: EntityContext,
    filters: AccountFilterInput,
    pagination: PaginationInput,
  ): Promise<ServiceResult<{ items: AccountRow[]; total: number }>> {
    return withServiceHandler('AccountingService', 'listAccounts', async () => {
      const conditions = [
        eq(accounts.organizationId, ctx.organizationId),
        eq(accounts.entityId, ctx.entityId),
        isNull(accounts.deletedAt),
      ];

      if (filters.accountType) {
        conditions.push(eq(accounts.accountType, filters.accountType));
      }
      if (filters.accountSubType) {
        conditions.push(eq(accounts.accountSubType, filters.accountSubType));
      }
      if (filters.parentAccountId) {
        conditions.push(eq(accounts.parentAccountId, filters.parentAccountId));
      }
      // isActive filter: explicit isActive takes priority, otherwise default to active-only
      // unless includeInactive is set
      if (filters.isActive !== undefined) {
        conditions.push(eq(accounts.isActive, filters.isActive));
      } else if (!filters.includeInactive) {
        conditions.push(eq(accounts.isActive, true));
      }
      if (filters.search) {
        const escaped = escapeIlike(filters.search);
        conditions.push(
          or(
            ilike(accounts.name, `%${escaped}%`),
            ilike(accounts.code, `%${escaped}%`),
          )!,
        );
      }

      const where = and(...conditions);

      // Get total count
      const [countResult] = await db
        .select({ value: count() })
        .from(accounts)
        .where(where);
      const total = countResult?.value ?? 0;

      // Get paginated results
      const sortColumn = pagination.sortBy === 'name' ? accounts.name
        : pagination.sortBy === 'code' ? accounts.code
        : pagination.sortBy === 'accountType' ? accounts.accountType
        : accounts.createdAt;

      const orderFn = pagination.sortOrder === 'asc' ? asc : desc;

      const offset = (pagination.page - 1) * pagination.pageSize;

      const items = await db
        .select()
        .from(accounts)
        .where(where)
        .orderBy(orderFn(sortColumn))
        .limit(pagination.pageSize)
        .offset(offset);

      return ok({ items, total });
    });
  },

  /**
   * Get a single account by ID, scoped to org+entity, soft-delete safe.
   */
  async getAccountById(
    ctx: EntityContext,
    accountId: string,
  ): Promise<ServiceResult<AccountRow>> {
    return withServiceHandler('AccountingService', 'getAccountById', async () => {
      const [account] = await db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            isNull(accounts.deletedAt),
          ),
        )
        .limit(1);

      if (!account) {
        return err(AppError.notFound('Account', accountId));
      }

      return ok(account);
    });
  },

  /**
   * Create a new account. Checks duplicate code, validates parent, auto-sets normalBalance.
   */
  async createAccount(
    ctx: EntityContext,
    input: CreateAccountInput,
  ): Promise<ServiceResult<AccountRow>> {
    return withServiceHandler('AccountingService', 'createAccount', async () => {
      // Check for duplicate code within entity
      const [existing] = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(
          and(
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            eq(accounts.code, input.code),
            isNull(accounts.deletedAt),
          ),
        )
        .limit(1);

      if (existing) {
        return err(AppError.conflict(`Account with code "${input.code}" already exists in this entity`));
      }

      // Validate parent account if provided
      if (input.parentAccountId) {
        const [parent] = await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.id, input.parentAccountId),
              eq(accounts.organizationId, ctx.organizationId),
              eq(accounts.entityId, ctx.entityId),
              isNull(accounts.deletedAt),
            ),
          )
          .limit(1);

        if (!parent) {
          return err(AppError.notFound('Parent account', input.parentAccountId));
        }
      }

      // Auto-set normalBalance based on accountType
      const normalBalance = inferNormalBalance(input.accountType);

      const [created] = await db
        .insert(accounts)
        .values({
          organizationId: ctx.organizationId,
          entityId: ctx.entityId,
          code: input.code,
          name: input.name,
          description: input.description,
          accountType: input.accountType,
          accountSubType: input.accountSubType,
          parentAccountId: input.parentAccountId,
          currency: input.currency,
          normalBalance,
          tags: input.tags ?? [],
          metadata: input.metadata ?? {},
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      if (!created) {
        return err(AppError.internal('Failed to create account'));
      }

      await auditService.log(ctx, {
        action: 'create',
        resourceType: 'account',
        resourceId: created.id,
        changes: { before: {}, after: created as unknown as Record<string, unknown> },
      });

      await deleteCache(cacheKeys.chartOfAccounts(ctx.entityId));

      return ok(created);
    });
  },

  /**
   * Update an account with optimistic locking.
   * Prevents changing accountType if account has posted journal lines.
   */
  async updateAccount(
    ctx: EntityContext,
    accountId: string,
    input: UpdateAccountInput,
  ): Promise<ServiceResult<AccountRow>> {
    return withServiceHandler('AccountingService', 'updateAccount', async () => {
      // Get current account for version check
      const [current] = await db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            isNull(accounts.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Account', accountId));
      }

      // Optimistic locking check
      if (current.version !== input.version) {
        return err(AppError.staleVersion('Account'));
      }

      // Don't allow changing accountType if account has posted journal lines
      if (input.accountType && input.accountType !== current.accountType) {
        const [postedLineCount] = await db
          .select({ value: count() })
          .from(journalLines)
          .innerJoin(journalEntries, eq(journalLines.journalEntryId, journalEntries.id))
          .where(
            and(
              eq(journalLines.accountId, accountId),
              eq(journalEntries.status, 'posted'),
            ),
          );

        if (postedLineCount && postedLineCount.value > 0) {
          return err(
            AppError.conflict('Cannot change account type for an account with posted journal entries'),
          );
        }
      }

      // Check code uniqueness if changing code
      if (input.code && input.code !== current.code) {
        const [codeConflict] = await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.organizationId, ctx.organizationId),
              eq(accounts.entityId, ctx.entityId),
              eq(accounts.code, input.code),
              isNull(accounts.deletedAt),
            ),
          )
          .limit(1);

        if (codeConflict && codeConflict.id !== accountId) {
          return err(AppError.conflict(`Account with code "${input.code}" already exists in this entity`));
        }
      }

      // Validate parent account if changing
      if (input.parentAccountId && input.parentAccountId !== current.parentAccountId) {
        const [parent] = await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(
            and(
              eq(accounts.id, input.parentAccountId),
              eq(accounts.organizationId, ctx.organizationId),
              eq(accounts.entityId, ctx.entityId),
              isNull(accounts.deletedAt),
            ),
          )
          .limit(1);

        if (!parent) {
          return err(AppError.notFound('Parent account', input.parentAccountId));
        }
      }

      const { version: _version, ...updateData } = input;

      // Recalculate normalBalance if accountType is changing
      const normalBalance = input.accountType
        ? inferNormalBalance(input.accountType)
        : undefined;

      const [updated] = await db
        .update(accounts)
        .set({
          ...updateData,
          ...(normalBalance && { normalBalance }),
          version: current.version + 1,
          updatedBy: ctx.userId,
        })
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.version, input.version), // Double-check version in WHERE
          ),
        )
        .returning();

      if (!updated) {
        return err(AppError.staleVersion('Account'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'account',
        resourceId: accountId,
        changes: {
          before: current as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
      });

      await deleteCache(cacheKeys.chartOfAccounts(ctx.entityId));

      return ok(updated);
    });
  },

  /**
   * Soft-delete an account. Blocks if it has any journal lines or is a system account.
   */
  async deleteAccount(
    ctx: EntityContext,
    accountId: string,
  ): Promise<ServiceResult<{ id: string }>> {
    return withServiceHandler('AccountingService', 'deleteAccount', async () => {
      const [current] = await db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            isNull(accounts.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Account', accountId));
      }

      // Block if system account
      if (current.isSystemAccount) {
        return err(AppError.conflict('Cannot delete a system account'));
      }

      // Block if account has ANY journal lines
      const [lineCount] = await db
        .select({ value: count() })
        .from(journalLines)
        .where(eq(journalLines.accountId, accountId));

      if (lineCount && lineCount.value > 0) {
        return err(
          AppError.conflict('Cannot delete account with existing journal lines. Deactivate it instead.'),
        );
      }

      await db
        .update(accounts)
        .set({
          deletedAt: sql`NOW()`,
          updatedBy: ctx.userId,
        })
        .where(eq(accounts.id, accountId));

      await auditService.log(ctx, {
        action: 'delete',
        resourceType: 'account',
        resourceId: accountId,
        changes: { before: current as unknown as Record<string, unknown>, after: {} },
      });

      await deleteCache(cacheKeys.chartOfAccounts(ctx.entityId));

      return ok({ id: accountId });
    });
  },

  // ══════════════════════════════════════════════
  // FISCAL PERIOD METHODS
  // ══════════════════════════════════════════════

  /**
   * List fiscal periods for the current entity, ordered by startDate desc.
   * Optionally filter by status and year.
   */
  async listFiscalPeriods(
    ctx: EntityContext,
    filters: FiscalPeriodFilterInput,
  ): Promise<ServiceResult<FiscalPeriodRow[]>> {
    return withServiceHandler('AccountingService', 'listFiscalPeriods', async () => {
      const conditions = [
        eq(fiscalPeriods.organizationId, ctx.organizationId),
        eq(fiscalPeriods.entityId, ctx.entityId),
      ];

      if (filters.status) {
        conditions.push(eq(fiscalPeriods.status, filters.status));
      }
      if (filters.year) {
        // Match periods whose startDate year matches the filter
        conditions.push(
          sql`EXTRACT(YEAR FROM ${fiscalPeriods.startDate}::date) = ${filters.year}`,
        );
      }

      const where = and(...conditions);

      const items = await db
        .select()
        .from(fiscalPeriods)
        .where(where)
        .orderBy(desc(fiscalPeriods.startDate));

      return ok(items);
    });
  },

  /**
   * Create a fiscal period. Validates no overlapping periods exist.
   */
  async createFiscalPeriod(
    ctx: EntityContext,
    input: CreateFiscalPeriodInput,
  ): Promise<ServiceResult<FiscalPeriodRow>> {
    return withServiceHandler('AccountingService', 'createFiscalPeriod', async () => {
      // Check for overlapping periods within this entity
      const [overlap] = await db
        .select({ id: fiscalPeriods.id })
        .from(fiscalPeriods)
        .where(
          and(
            eq(fiscalPeriods.organizationId, ctx.organizationId),
            eq(fiscalPeriods.entityId, ctx.entityId),
            // Overlap: existing.start <= input.end AND existing.end >= input.start
            lte(fiscalPeriods.startDate, input.endDate),
            gte(fiscalPeriods.endDate, input.startDate),
          ),
        )
        .limit(1);

      if (overlap) {
        return err(
          AppError.conflict('Fiscal period overlaps with an existing period'),
        );
      }

      const [created] = await db
        .insert(fiscalPeriods)
        .values({
          organizationId: ctx.organizationId,
          entityId: ctx.entityId,
          name: input.name,
          startDate: input.startDate,
          endDate: input.endDate,
          metadata: input.metadata ?? {},
          createdBy: ctx.userId,
          updatedBy: ctx.userId,
        })
        .returning();

      if (!created) {
        return err(AppError.internal('Failed to create fiscal period'));
      }

      await auditService.log(ctx, {
        action: 'create',
        resourceType: 'fiscal_period',
        resourceId: created.id,
        changes: { before: {}, after: created as unknown as Record<string, unknown> },
      });

      return ok(created);
    });
  },

  /**
   * Update fiscal period status with lifecycle enforcement:
   * open -> closing -> closed -> locked (no backwards transitions).
   */
  async updateFiscalPeriodStatus(
    ctx: EntityContext,
    periodId: string,
    input: UpdateFiscalPeriodStatusInput,
  ): Promise<ServiceResult<FiscalPeriodRow>> {
    return withServiceHandler('AccountingService', 'updateFiscalPeriodStatus', async () => {
      const [current] = await db
        .select()
        .from(fiscalPeriods)
        .where(
          and(
            eq(fiscalPeriods.id, periodId),
            eq(fiscalPeriods.organizationId, ctx.organizationId),
            eq(fiscalPeriods.entityId, ctx.entityId),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Fiscal period', periodId));
      }

      if (current.version !== input.version) {
        return err(AppError.staleVersion('Fiscal period'));
      }

      // Enforce lifecycle: only forward transitions allowed
      const currentOrder = PERIOD_STATUS_ORDER[current.status];
      const targetOrder = PERIOD_STATUS_ORDER[input.status];

      if (targetOrder === undefined || currentOrder === undefined) {
        return err(AppError.badRequest(`Invalid period status: ${input.status}`));
      }

      if (targetOrder <= currentOrder) {
        return err(
          AppError.conflict(
            `Cannot transition fiscal period from "${current.status}" to "${input.status}". Only forward transitions are allowed (open -> closing -> closed -> locked).`,
          ),
        );
      }

      // Must be sequential steps (no skipping)
      if (targetOrder !== currentOrder + 1) {
        return err(
          AppError.conflict(
            `Cannot skip statuses. Current: "${current.status}", requested: "${input.status}". Next valid status: "${Object.entries(PERIOD_STATUS_ORDER).find(([, v]) => v === currentOrder + 1)?.[0]}".`,
          ),
        );
      }

      // Set closedAt/closedBy when transitioning to closing or closed
      const closingFields: Record<string, unknown> = {};
      if (input.status === 'closing' || input.status === 'closed') {
        closingFields.closedAt = sql`NOW()`;
        closingFields.closedBy = ctx.userId;
      }

      const [updated] = await db
        .update(fiscalPeriods)
        .set({
          status: input.status,
          version: current.version + 1,
          ...closingFields,
          updatedBy: ctx.userId,
        })
        .where(
          and(
            eq(fiscalPeriods.id, periodId),
            eq(fiscalPeriods.status, current.status), // Prevent concurrent status changes
            eq(fiscalPeriods.version, input.version),
          ),
        )
        .returning();

      if (!updated) {
        return err(AppError.conflict('Fiscal period status was changed by another user'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'fiscal_period',
        resourceId: periodId,
        changes: {
          before: current as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
      });

      return ok(updated);
    });
  },

  // ══════════════════════════════════════════════
  // JOURNAL ENTRY METHODS
  // ══════════════════════════════════════════════

  /**
   * List journal entries with filters and pagination.
   */
  async listJournalEntries(
    ctx: EntityContext,
    filters: JournalEntryFilterInput,
    pagination: PaginationInput,
  ): Promise<ServiceResult<{ items: JournalEntryRow[]; total: number }>> {
    return withServiceHandler('AccountingService', 'listJournalEntries', async () => {
      const conditions = [
        eq(journalEntries.organizationId, ctx.organizationId),
        eq(journalEntries.entityId, ctx.entityId),
        isNull(journalEntries.deletedAt),
      ];

      if (filters.status) {
        conditions.push(eq(journalEntries.status, filters.status));
      }
      if (filters.source) {
        conditions.push(eq(journalEntries.source, filters.source));
      }
      if (filters.fiscalPeriodId) {
        conditions.push(eq(journalEntries.fiscalPeriodId, filters.fiscalPeriodId));
      }
      if (filters.fromDate) {
        conditions.push(gte(journalEntries.date, filters.fromDate));
      }
      if (filters.toDate) {
        conditions.push(lte(journalEntries.date, filters.toDate));
      }
      if (filters.search) {
        const escaped = escapeIlike(filters.search);
        conditions.push(
          or(
            ilike(journalEntries.description, `%${escaped}%`),
            ilike(journalEntries.entryNumber, `%${escaped}%`),
            ilike(journalEntries.referenceNumber, `%${escaped}%`),
          )!,
        );
      }

      // If filtering by accountId, we need entries that have a line with that account
      if (filters.accountId) {
        const entryIdsWithAccount = db
          .select({ journalEntryId: journalLines.journalEntryId })
          .from(journalLines)
          .where(eq(journalLines.accountId, filters.accountId));

        conditions.push(
          inArray(journalEntries.id, entryIdsWithAccount),
        );
      }

      const where = and(...conditions);

      // Get total count
      const [countResult] = await db
        .select({ value: count() })
        .from(journalEntries)
        .where(where);
      const total = countResult?.value ?? 0;

      // Get paginated results
      const sortColumn = pagination.sortBy === 'date' ? journalEntries.date
        : pagination.sortBy === 'entryNumber' ? journalEntries.entryNumber
        : pagination.sortBy === 'status' ? journalEntries.status
        : journalEntries.createdAt;

      const orderFn = pagination.sortOrder === 'asc' ? asc : desc;

      const offset = (pagination.page - 1) * pagination.pageSize;

      const items = await db
        .select()
        .from(journalEntries)
        .where(where)
        .orderBy(orderFn(sortColumn))
        .limit(pagination.pageSize)
        .offset(offset);

      return ok({ items, total });
    });
  },

  /**
   * Get a journal entry by ID with its lines. Scoped to org+entity.
   */
  async getJournalEntryById(
    ctx: EntityContext,
    entryId: string,
  ): Promise<ServiceResult<JournalEntryRow & { lines: JournalLineRow[] }>> {
    return withServiceHandler('AccountingService', 'getJournalEntryById', async () => {
      const [entry] = await db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.organizationId, ctx.organizationId),
            eq(journalEntries.entityId, ctx.entityId),
            isNull(journalEntries.deletedAt),
          ),
        )
        .limit(1);

      if (!entry) {
        return err(AppError.notFound('Journal entry', entryId));
      }

      const lines = await db
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, entryId))
        .orderBy(asc(journalLines.lineOrder));

      return ok({ ...entry, lines });
    });
  },

  /**
   * Create a journal entry in 'draft' status.
   * Validates fiscal period is open, all accounts exist and are active, debits=credits.
   * Auto-generates sequential entry number (JE-000001).
   * Uses db.transaction() for entry + lines.
   */
  async createJournalEntry(
    ctx: EntityContext,
    input: CreateJournalEntryInput,
  ): Promise<ServiceResult<JournalEntryRow & { lines: JournalLineRow[] }>> {
    return withServiceHandler('AccountingService', 'createJournalEntry', async () => {
      // Validate fiscal period is open
      const [period] = await db
        .select()
        .from(fiscalPeriods)
        .where(
          and(
            eq(fiscalPeriods.id, input.fiscalPeriodId),
            eq(fiscalPeriods.organizationId, ctx.organizationId),
            eq(fiscalPeriods.entityId, ctx.entityId),
          ),
        )
        .limit(1);

      if (!period) {
        return err(AppError.notFound('Fiscal period', input.fiscalPeriodId));
      }

      if (period.status !== 'open') {
        return err(
          AppError.conflict(`Cannot create journal entry in fiscal period with status "${period.status}". Period must be open.`),
        );
      }

      // Validate all account IDs exist and are active
      const accountIds = input.lines.map((line) => line.accountId);
      const uniqueAccountIds = [...new Set(accountIds)];

      const existingAccounts = await db
        .select({ id: accounts.id, isActive: accounts.isActive })
        .from(accounts)
        .where(
          and(
            inArray(accounts.id, uniqueAccountIds),
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            isNull(accounts.deletedAt),
          ),
        );

      if (existingAccounts.length !== uniqueAccountIds.length) {
        const foundIds = new Set(existingAccounts.map((a) => a.id));
        const missingIds = uniqueAccountIds.filter((id) => !foundIds.has(id));
        return err(AppError.badRequest(`Account(s) not found: ${missingIds.join(', ')}`));
      }

      const inactiveAccounts = existingAccounts.filter((a) => !a.isActive);
      if (inactiveAccounts.length > 0) {
        return err(
          AppError.badRequest(`Account(s) are inactive: ${inactiveAccounts.map((a) => a.id).join(', ')}`),
        );
      }

      // Validate debits = credits
      const totalDebits = input.lines.reduce(
        (sum, line) => sum + parseFloat(String(line.debit)),
        0,
      );
      const totalCredits = input.lines.reduce(
        (sum, line) => sum + parseFloat(String(line.credit)),
        0,
      );

      if (Math.abs(totalDebits - totalCredits) >= 0.0001) {
        return err(
          AppError.badRequest(
            `Journal entry is unbalanced: total debits (${totalDebits.toFixed(4)}) must equal total credits (${totalCredits.toFixed(4)})`,
          ),
        );
      }

      // Create entry + lines in a transaction (entry number generated inside tx to prevent races)
      const result = await db.transaction(async (tx) => {
        // Generate sequential entry number within entity (INSIDE transaction for concurrency safety)
        const [maxEntry] = await tx
          .select({ entryNumber: journalEntries.entryNumber })
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.organizationId, ctx.organizationId),
              eq(journalEntries.entityId, ctx.entityId),
            ),
          )
          .orderBy(desc(journalEntries.entryNumber))
          .limit(1);

        let nextNumber = 1;
        if (maxEntry?.entryNumber) {
          const match = maxEntry.entryNumber.match(/JE-(\d+)/);
          if (match) {
            nextNumber = parseInt(match[1]!, 10) + 1;
          }
        }
        const entryNumber = `JE-${String(nextNumber).padStart(6, '0')}`;

        const [entry] = await tx
          .insert(journalEntries)
          .values({
            organizationId: ctx.organizationId,
            entityId: ctx.entityId,
            fiscalPeriodId: input.fiscalPeriodId,
            entryNumber,
            date: input.date,
            description: input.description,
            memo: input.memo,
            status: 'draft',
            source: input.source,
            referenceNumber: input.referenceNumber,
            currency: input.currency,
            exchangeRate: input.exchangeRate,
            attachments: input.attachments ?? [],
            metadata: input.metadata ?? {},
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          })
          .returning();

        if (!entry) {
          throw new Error('Failed to insert journal entry');
        }

        const lineValues = input.lines.map((line, idx) => ({
          journalEntryId: entry.id,
          accountId: line.accountId,
          description: line.description,
          debit: String(line.debit),
          credit: String(line.credit),
          currency: line.currency,
          exchangeRate: line.exchangeRate,
          lineOrder: idx,
        }));

        const lines = await tx
          .insert(journalLines)
          .values(lineValues)
          .returning();

        return { ...entry, lines };
      });

      await auditService.log(ctx, {
        action: 'create',
        resourceType: 'journal_entry',
        resourceId: result.id,
        changes: { before: {}, after: result as unknown as Record<string, unknown> },
      });

      return ok(result);
    });
  },

  /**
   * Update a journal entry (only when status='draft').
   * Optimistic locking. If lines provided, replaces all lines in a transaction.
   */
  async updateJournalEntry(
    ctx: EntityContext,
    entryId: string,
    input: UpdateJournalEntryInput,
  ): Promise<ServiceResult<JournalEntryRow & { lines: JournalLineRow[] }>> {
    return withServiceHandler('AccountingService', 'updateJournalEntry', async () => {
      // Get current entry
      const [current] = await db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.organizationId, ctx.organizationId),
            eq(journalEntries.entityId, ctx.entityId),
            isNull(journalEntries.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Journal entry', entryId));
      }

      if (current.status !== 'draft') {
        return err(
          AppError.conflict(`Cannot update journal entry with status "${current.status}". Only draft entries can be updated.`),
        );
      }

      // Optimistic locking check
      if (current.version !== input.version) {
        return err(AppError.staleVersion('Journal entry'));
      }

      // If lines are provided, validate them
      if (input.lines) {
        // Validate all account IDs exist and are active
        const accountIds = input.lines.map((line) => line.accountId);
        const uniqueAccountIds = [...new Set(accountIds)];

        const existingAccounts = await db
          .select({ id: accounts.id, isActive: accounts.isActive })
          .from(accounts)
          .where(
            and(
              inArray(accounts.id, uniqueAccountIds),
              eq(accounts.organizationId, ctx.organizationId),
              eq(accounts.entityId, ctx.entityId),
              isNull(accounts.deletedAt),
            ),
          );

        if (existingAccounts.length !== uniqueAccountIds.length) {
          const foundIds = new Set(existingAccounts.map((a) => a.id));
          const missingIds = uniqueAccountIds.filter((id) => !foundIds.has(id));
          return err(AppError.badRequest(`Account(s) not found: ${missingIds.join(', ')}`));
        }

        const inactiveAccounts = existingAccounts.filter((a) => !a.isActive);
        if (inactiveAccounts.length > 0) {
          return err(
            AppError.badRequest(`Account(s) are inactive: ${inactiveAccounts.map((a) => a.id).join(', ')}`),
          );
        }

        // Validate debits = credits
        const totalDebits = input.lines.reduce(
          (s, line) => s + parseFloat(String(line.debit)),
          0,
        );
        const totalCredits = input.lines.reduce(
          (s, line) => s + parseFloat(String(line.credit)),
          0,
        );

        if (Math.abs(totalDebits - totalCredits) >= 0.0001) {
          return err(
            AppError.badRequest(
              `Journal entry is unbalanced: total debits (${totalDebits.toFixed(4)}) must equal total credits (${totalCredits.toFixed(4)})`,
            ),
          );
        }
      }

      const { version: _version, lines: inputLines, ...updateData } = input;

      // Update entry + optionally replace lines in a transaction
      try {
        const result = await db.transaction(async (tx) => {
          const [updated] = await tx
            .update(journalEntries)
            .set({
              ...updateData,
              version: current.version + 1,
              updatedBy: ctx.userId,
            })
            .where(
              and(
                eq(journalEntries.id, entryId),
                eq(journalEntries.version, input.version), // Double-check version in WHERE
              ),
            )
            .returning();

          if (!updated) {
            throw new Error('STALE_VERSION');
          }

          let lines: JournalLineRow[];

          if (inputLines) {
            // Delete old lines
            await tx
              .delete(journalLines)
              .where(eq(journalLines.journalEntryId, entryId));

            // Insert new lines
            const lineValues = inputLines.map((line, idx) => ({
              journalEntryId: entryId,
              accountId: line.accountId,
              description: line.description,
              debit: String(line.debit),
              credit: String(line.credit),
              currency: line.currency,
              exchangeRate: line.exchangeRate,
              lineOrder: idx,
            }));

            lines = await tx
              .insert(journalLines)
              .values(lineValues)
              .returning();
          } else {
            // Fetch existing lines
            lines = await tx
              .select()
              .from(journalLines)
              .where(eq(journalLines.journalEntryId, entryId))
              .orderBy(asc(journalLines.lineOrder));
          }

          return { ...updated, lines };
        });

        await auditService.log(ctx, {
          action: 'update',
          resourceType: 'journal_entry',
          resourceId: entryId,
          changes: {
            before: current as unknown as Record<string, unknown>,
            after: result as unknown as Record<string, unknown>,
          },
        });

        return ok(result);
      } catch (error) {
        if (error instanceof Error && error.message === 'STALE_VERSION') {
          return err(AppError.staleVersion('Journal entry'));
        }
        throw error; // Re-throw so withServiceHandler catches it
      }
    });
  },

  /**
   * Post a journal entry (draft -> posted).
   * Optimistic locking. Re-validates debits=credits. Sets postedAt/postedBy.
   */
  async postJournalEntry(
    ctx: EntityContext,
    entryId: string,
    input: PostJournalEntryInput,
  ): Promise<ServiceResult<JournalEntryRow>> {
    return withServiceHandler('AccountingService', 'postJournalEntry', async () => {
      const [current] = await db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.organizationId, ctx.organizationId),
            eq(journalEntries.entityId, ctx.entityId),
            isNull(journalEntries.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Journal entry', entryId));
      }

      if (current.status !== 'draft') {
        return err(
          AppError.conflict(`Cannot post journal entry with status "${current.status}". Only draft entries can be posted.`),
        );
      }

      // Optimistic locking check
      if (current.version !== input.version) {
        return err(AppError.staleVersion('Journal entry'));
      }

      // Re-validate debits = credits from the actual lines in DB
      const lines = await db
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, entryId));

      if (lines.length < 2) {
        return err(AppError.badRequest('Journal entry must have at least 2 lines'));
      }

      const totalDebits = lines.reduce(
        (s, line) => s + parseFloat(line.debit),
        0,
      );
      const totalCredits = lines.reduce(
        (s, line) => s + parseFloat(line.credit),
        0,
      );

      if (Math.abs(totalDebits - totalCredits) >= 0.0001) {
        return err(
          AppError.badRequest(
            `Journal entry is unbalanced: total debits (${totalDebits.toFixed(4)}) must equal total credits (${totalCredits.toFixed(4)})`,
          ),
        );
      }

      const [updated] = await db
        .update(journalEntries)
        .set({
          status: 'posted',
          postedAt: sql`NOW()`,
          postedBy: ctx.userId,
          version: current.version + 1,
          updatedBy: ctx.userId,
        })
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.version, input.version),
          ),
        )
        .returning();

      if (!updated) {
        return err(AppError.staleVersion('Journal entry'));
      }

      await auditService.log(ctx, {
        action: 'post',
        resourceType: 'journal_entry',
        resourceId: entryId,
        changes: {
          before: current as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
      });

      await deleteCache(cacheKeys.chartOfAccounts(ctx.entityId));

      return ok(updated);
    });
  },

  /**
   * Void a journal entry (posted -> voided).
   * Optimistic locking. Sets voidedAt/voidedBy/voidReason.
   * Creates an auto-posted reversal entry (source='system', reversalOf=original).
   */
  async voidJournalEntry(
    ctx: EntityContext,
    entryId: string,
    input: VoidJournalEntryInput,
  ): Promise<ServiceResult<{ voidedEntry: JournalEntryRow; reversalEntry: JournalEntryRow & { lines: JournalLineRow[] } }>> {
    return withServiceHandler('AccountingService', 'voidJournalEntry', async () => {
      const [current] = await db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.id, entryId),
            eq(journalEntries.organizationId, ctx.organizationId),
            eq(journalEntries.entityId, ctx.entityId),
            isNull(journalEntries.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Journal entry', entryId));
      }

      if (current.status !== 'posted') {
        return err(
          AppError.conflict(`Cannot void journal entry with status "${current.status}". Only posted entries can be voided.`),
        );
      }

      // Optimistic locking check
      if (current.version !== input.version) {
        return err(AppError.staleVersion('Journal entry'));
      }

      // Get original lines for reversal
      const originalLines = await db
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, entryId))
        .orderBy(asc(journalLines.lineOrder));

      try {
        const result = await db.transaction(async (tx) => {
          // Generate reversal entry number INSIDE transaction for concurrency safety
          const [maxEntry] = await tx
            .select({ entryNumber: journalEntries.entryNumber })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.organizationId, ctx.organizationId),
                eq(journalEntries.entityId, ctx.entityId),
              ),
            )
            .orderBy(desc(journalEntries.entryNumber))
            .limit(1);

          let nextNumber = 1;
          if (maxEntry?.entryNumber) {
            const match = maxEntry.entryNumber.match(/JE-(\d+)/);
            if (match) {
              nextNumber = parseInt(match[1]!, 10) + 1;
            }
          }
          const reversalEntryNumber = `JE-${String(nextNumber).padStart(6, '0')}`;

          // Void the original entry
          const [voidedEntry] = await tx
            .update(journalEntries)
            .set({
              status: 'voided',
              voidedAt: sql`NOW()`,
              voidedBy: ctx.userId,
              voidReason: input.reason,
              version: current.version + 1,
              updatedBy: ctx.userId,
            })
            .where(
              and(
                eq(journalEntries.id, entryId),
                eq(journalEntries.version, input.version),
              ),
            )
            .returning();

          if (!voidedEntry) {
            throw new Error('STALE_VERSION');
          }

          // Create auto-posted reversal entry
          const [reversalEntry] = await tx
            .insert(journalEntries)
            .values({
              organizationId: ctx.organizationId,
              entityId: ctx.entityId,
              fiscalPeriodId: current.fiscalPeriodId,
              entryNumber: reversalEntryNumber,
              date: current.date,
              description: `Reversal of ${current.entryNumber}: ${input.reason}`,
              memo: `Auto-generated reversal of voided entry ${current.entryNumber}`,
              status: 'posted',
              source: 'system',
              reversalOf: entryId,
              currency: current.currency,
              exchangeRate: current.exchangeRate,
              postedAt: sql`NOW()`,
              postedBy: ctx.userId,
              attachments: [],
              metadata: { reversedEntryId: entryId, reason: input.reason },
              createdBy: ctx.userId,
              updatedBy: ctx.userId,
            })
            .returning();

          if (!reversalEntry) {
            throw new Error('Failed to create reversal entry');
          }

          // Create reversal lines (swap debits and credits)
          const reversalLineValues = originalLines.map((line, idx) => ({
            journalEntryId: reversalEntry.id,
            accountId: line.accountId,
            description: `Reversal: ${line.description ?? ''}`.trim(),
            debit: line.credit, // Swap: original credit becomes reversal debit
            credit: line.debit, // Swap: original debit becomes reversal credit
            currency: line.currency,
            exchangeRate: line.exchangeRate,
            lineOrder: idx,
          }));

          const reversalLines = await tx
            .insert(journalLines)
            .values(reversalLineValues)
            .returning();

          return {
            voidedEntry,
            reversalEntry: { ...reversalEntry, lines: reversalLines },
          };
        });

        await auditService.log(ctx, {
          action: 'void',
          resourceType: 'journal_entry',
          resourceId: entryId,
          changes: {
            before: current as unknown as Record<string, unknown>,
            after: result.voidedEntry as unknown as Record<string, unknown>,
          },
        });

        await auditService.log(ctx, {
          action: 'create',
          resourceType: 'journal_entry',
          resourceId: result.reversalEntry.id,
          changes: {
            before: {},
            after: result.reversalEntry as unknown as Record<string, unknown>,
          },
        });

        await deleteCache(cacheKeys.chartOfAccounts(ctx.entityId));

        return ok(result);
      } catch (error) {
        if (error instanceof Error && error.message === 'STALE_VERSION') {
          return err(AppError.staleVersion('Journal entry'));
        }
        throw error; // Re-throw so withServiceHandler catches it
      }
    });
  },

  // ══════════════════════════════════════════════
  // REPORT METHODS
  // ══════════════════════════════════════════════

  /**
   * Get trial balance: sum posted journal lines per account where entry date <= asOfDate.
   * Returns account info with debit/credit totals and computed balance.
   */
  async getTrialBalance(
    ctx: EntityContext,
    params: TrialBalanceParamsInput,
  ): Promise<ServiceResult<TrialBalanceRow[]>> {
    return withServiceHandler('AccountingService', 'getTrialBalance', async () => {
      const conditions = [
        eq(accounts.organizationId, ctx.organizationId),
        eq(accounts.entityId, ctx.entityId),
        isNull(accounts.deletedAt),
        eq(accounts.isActive, true),
      ];

      if (params.accountType) {
        conditions.push(eq(accounts.accountType, params.accountType));
      }

      const accountWhere = and(...conditions);

      // Query: sum posted journal lines per account up to asOfDate.
      // IMPORTANT: Join journal_entries FIRST (filtered to posted+date+not-deleted),
      // then join journal_lines only for matching entries. This prevents draft/voided
      // entries from being included in the sum.
      const rows = await db
        .select({
          accountId: accounts.id,
          accountCode: accounts.code,
          accountName: accounts.name,
          accountType: accounts.accountType,
          normalBalance: accounts.normalBalance,
          debit: sql<string>`COALESCE(SUM(${journalLines.debit}), 0)`.as('total_debit'),
          credit: sql<string>`COALESCE(SUM(${journalLines.credit}), 0)`.as('total_credit'),
        })
        .from(accounts)
        .leftJoin(
          journalLines,
          and(
            eq(journalLines.accountId, accounts.id),
            sql`${journalLines.journalEntryId} IN (
              SELECT ${journalEntries.id} FROM ${journalEntries}
              WHERE ${journalEntries.status} = 'posted'
                AND ${journalEntries.date} <= ${params.asOfDate}
                AND ${journalEntries.deletedAt} IS NULL
            )`,
          ),
        )
        .where(accountWhere)
        .groupBy(
          accounts.id,
          accounts.code,
          accounts.name,
          accounts.accountType,
          accounts.normalBalance,
        )
        .orderBy(asc(accounts.code));

      // Calculate balance and optionally filter zero balances
      const result: TrialBalanceRow[] = [];

      for (const row of rows) {
        const debitAmount = parseFloat(row.debit);
        const creditAmount = parseFloat(row.credit);
        const balance = row.normalBalance === 'debit'
          ? debitAmount - creditAmount
          : creditAmount - debitAmount;

        // Skip zero balances unless explicitly requested
        if (!params.includeZeroBalances && debitAmount === 0 && creditAmount === 0) {
          continue;
        }

        result.push({
          accountId: row.accountId,
          accountCode: row.accountCode,
          accountName: row.accountName,
          accountType: row.accountType,
          normalBalance: row.normalBalance,
          debit: debitAmount.toFixed(4),
          credit: creditAmount.toFixed(4),
          balance: balance.toFixed(4),
        });
      }

      return ok(result);
    });
  },

  /**
   * Get general ledger: all posted journal lines for an account within a date range.
   * Returns line-level detail with running balance, ordered by date and entry number.
   */
  async getGeneralLedger(
    ctx: EntityContext,
    params: GeneralLedgerParamsInput,
  ): Promise<ServiceResult<GeneralLedgerRow[]>> {
    return withServiceHandler('AccountingService', 'getGeneralLedger', async () => {
      // Verify account exists and belongs to this entity
      const [account] = await db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, params.accountId),
            eq(accounts.organizationId, ctx.organizationId),
            eq(accounts.entityId, ctx.entityId),
            isNull(accounts.deletedAt),
          ),
        )
        .limit(1);

      if (!account) {
        return err(AppError.notFound('Account', params.accountId));
      }

      // Get all posted lines for this account in date range
      const rows = await db
        .select({
          journalEntryId: journalEntries.id,
          entryNumber: journalEntries.entryNumber,
          date: journalEntries.date,
          description: journalLines.description,
          entryDescription: journalEntries.description,
          debit: journalLines.debit,
          credit: journalLines.credit,
        })
        .from(journalLines)
        .innerJoin(
          journalEntries,
          eq(journalLines.journalEntryId, journalEntries.id),
        )
        .where(
          and(
            eq(journalLines.accountId, params.accountId),
            eq(journalEntries.status, 'posted'),
            eq(journalEntries.organizationId, ctx.organizationId),
            eq(journalEntries.entityId, ctx.entityId),
            isNull(journalEntries.deletedAt),
            gte(journalEntries.date, params.fromDate),
            lte(journalEntries.date, params.toDate),
          ),
        )
        .orderBy(asc(journalEntries.date), asc(journalEntries.entryNumber));

      // Calculate running balance
      let runningBalance = 0;
      const isDebitNormal = account.normalBalance === 'debit';

      const result: GeneralLedgerRow[] = rows.map((row) => {
        const debitAmount = parseFloat(row.debit);
        const creditAmount = parseFloat(row.credit);

        if (isDebitNormal) {
          runningBalance += debitAmount - creditAmount;
        } else {
          runningBalance += creditAmount - debitAmount;
        }

        return {
          journalEntryId: row.journalEntryId,
          entryNumber: row.entryNumber ?? '',
          date: row.date,
          description: row.description ?? row.entryDescription,
          debit: debitAmount.toFixed(4),
          credit: creditAmount.toFixed(4),
          runningBalance: runningBalance.toFixed(4),
        };
      });

      return ok(result);
    });
  },
};
