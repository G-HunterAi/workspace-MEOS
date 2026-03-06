import { db } from '@meos/db';
import { entities, entityMemberships } from '@meos/db/src/schema';
import { eq, and, isNull, ilike, sql, desc, asc, count } from 'drizzle-orm';
import type { EntityContext } from '@meos/types';
import { type ServiceResult, AppError, ok, err } from '@meos/types';
import type { CreateEntityInput, UpdateEntityInput, EntityFilterInput } from '@meos/validators';
import type { PaginationInput } from '@meos/validators';
import { auditService } from './audit.service';
import { withServiceHandler } from './with-service-handler';
import { escapeIlike } from '@/lib/utils/sanitize';

// Infer the select type from the entities table
type EntityRow = typeof entities.$inferSelect;

export const entityService = {
  /**
   * List entities for the current organization with filters and pagination.
   */
  async list(
    ctx: EntityContext,
    filters: EntityFilterInput,
    pagination: PaginationInput,
  ): Promise<ServiceResult<{ items: EntityRow[]; total: number }>> {
    return withServiceHandler('EntityService', 'list', async () => {
      const conditions = [
        eq(entities.organizationId, ctx.organizationId),
        isNull(entities.deletedAt),
      ];

      if (filters.status) {
        conditions.push(eq(entities.status, filters.status));
      }
      if (filters.entityType) {
        conditions.push(eq(entities.entityType, filters.entityType));
      }
      if (filters.parentEntityId) {
        conditions.push(eq(entities.parentEntityId, filters.parentEntityId));
      }
      if (filters.search) {
        conditions.push(
          ilike(entities.name, `%${escapeIlike(filters.search)}%`),
        );
      }

      const where = and(...conditions);

      // Get total count
      const [countResult] = await db
        .select({ value: count() })
        .from(entities)
        .where(where);
      const total = countResult?.value ?? 0;

      // Get paginated results
      const sortColumn = pagination.sortBy === 'name' ? entities.name
        : pagination.sortBy === 'entityType' ? entities.entityType
        : pagination.sortBy === 'status' ? entities.status
        : entities.createdAt;

      const orderFn = pagination.sortOrder === 'asc' ? asc : desc;

      const offset = (pagination.page - 1) * pagination.pageSize;

      const items = await db
        .select()
        .from(entities)
        .where(where)
        .orderBy(orderFn(sortColumn))
        .limit(pagination.pageSize)
        .offset(offset);

      return ok({ items, total });
    });
  },

  /**
   * Get a single entity by ID.
   */
  async getById(
    ctx: EntityContext,
    entityId: string,
  ): Promise<ServiceResult<EntityRow>> {
    return withServiceHandler('EntityService', 'getById', async () => {
      const [entity] = await db
        .select()
        .from(entities)
        .where(
          and(
            eq(entities.id, entityId),
            eq(entities.organizationId, ctx.organizationId),
            isNull(entities.deletedAt),
          ),
        )
        .limit(1);

      if (!entity) {
        return err(AppError.notFound('Entity', entityId));
      }

      return ok(entity);
    });
  },

  /**
   * Create a new entity.
   */
  async create(
    ctx: EntityContext,
    input: CreateEntityInput,
  ): Promise<ServiceResult<EntityRow>> {
    return withServiceHandler('EntityService', 'create', async () => {
      // Check for duplicate name within org
      const [existing] = await db
        .select({ id: entities.id })
        .from(entities)
        .where(
          and(
            eq(entities.organizationId, ctx.organizationId),
            eq(entities.name, input.name),
            isNull(entities.deletedAt),
          ),
        )
        .limit(1);

      if (existing) {
        return err(AppError.conflict(`Entity with name "${input.name}" already exists`));
      }

      // Validate parent entity if provided
      if (input.parentEntityId) {
        const [parent] = await db
          .select({ id: entities.id })
          .from(entities)
          .where(
            and(
              eq(entities.id, input.parentEntityId),
              eq(entities.organizationId, ctx.organizationId),
              isNull(entities.deletedAt),
            ),
          )
          .limit(1);

        if (!parent) {
          return err(AppError.notFound('Parent entity', input.parentEntityId));
        }
      }

      const created = await db.transaction(async (tx) => {
        const [entity] = await tx
          .insert(entities)
          .values({
            organizationId: ctx.organizationId,
            name: input.name,
            legalName: input.legalName,
            entityType: input.entityType,
            jurisdiction: input.jurisdiction,
            formationDate: input.formationDate?.toISOString().split('T')[0],
            einLast4: input.einLast4,
            stateId: input.stateId,
            registeredAgent: input.registeredAgent,
            principalAddress: input.principalAddress,
            mailingAddress: input.mailingAddress,
            fiscalYearEnd: input.fiscalYearEnd,
            defaultCurrency: input.defaultCurrency,
            parentEntityId: input.parentEntityId,
            settings: input.settings ?? {},
            createdBy: ctx.userId,
            updatedBy: ctx.userId,
          })
          .returning();

        if (!entity) {
          throw new Error('Failed to create entity');
        }

        // Auto-create entity membership for creator as entity_admin
        await tx.insert(entityMemberships).values({
          organizationId: ctx.organizationId,
          entityId: entity.id,
          userId: ctx.userId,
          role: 'entity_admin',
        });

        return entity;
      });

      // Audit log (outside transaction — acceptable to fail independently)
      await auditService.log(ctx, {
        action: 'create',
        resourceType: 'entity',
        resourceId: created.id,
        changes: { before: {}, after: created as unknown as Record<string, unknown> },
      });

      return ok(created);
    });
  },

  /**
   * Update an entity (with optimistic locking).
   */
  async update(
    ctx: EntityContext,
    entityId: string,
    input: UpdateEntityInput,
  ): Promise<ServiceResult<EntityRow>> {
    return withServiceHandler('EntityService', 'update', async () => {
      // Get current entity for version check
      const [current] = await db
        .select()
        .from(entities)
        .where(
          and(
            eq(entities.id, entityId),
            eq(entities.organizationId, ctx.organizationId),
            isNull(entities.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Entity', entityId));
      }

      // Optimistic locking check
      if (current.version !== input.version) {
        return err(AppError.staleVersion('Entity'));
      }

      // Check name uniqueness if changing name
      if (input.name && input.name !== current.name) {
        const [nameConflict] = await db
          .select({ id: entities.id })
          .from(entities)
          .where(
            and(
              eq(entities.organizationId, ctx.organizationId),
              eq(entities.name, input.name),
              isNull(entities.deletedAt),
            ),
          )
          .limit(1);

        if (nameConflict && nameConflict.id !== entityId) {
          return err(AppError.conflict(`Entity with name "${input.name}" already exists`));
        }
      }

      const { version: _version, formationDate, ...updateData } = input;

      const [updated] = await db
        .update(entities)
        .set({
          ...updateData,
          ...(formationDate && { formationDate: formationDate.toISOString().split('T')[0] }),
          version: current.version + 1,
          updatedBy: ctx.userId,
        })
        .where(
          and(
            eq(entities.id, entityId),
            eq(entities.version, input.version), // Double-check version in WHERE
          ),
        )
        .returning();

      if (!updated) {
        return err(AppError.staleVersion('Entity'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'entity',
        resourceId: entityId,
        changes: {
          before: current as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
      });

      return ok(updated);
    });
  },

  /**
   * Soft-delete an entity.
   */
  async delete(
    ctx: EntityContext,
    entityId: string,
  ): Promise<ServiceResult<{ id: string }>> {
    return withServiceHandler('EntityService', 'delete', async () => {
      const [current] = await db
        .select()
        .from(entities)
        .where(
          and(
            eq(entities.id, entityId),
            eq(entities.organizationId, ctx.organizationId),
            isNull(entities.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Entity', entityId));
      }

      // Check for child entities
      const [childCount] = await db
        .select({ value: count() })
        .from(entities)
        .where(
          and(
            eq(entities.parentEntityId, entityId),
            isNull(entities.deletedAt),
          ),
        );

      if (childCount && childCount.value > 0) {
        return err(
          AppError.conflict('Cannot delete entity with child entities. Remove or reassign children first.'),
        );
      }

      await db
        .update(entities)
        .set({
          deletedAt: sql`NOW()`,
          updatedBy: ctx.userId,
        })
        .where(eq(entities.id, entityId));

      await auditService.log(ctx, {
        action: 'delete',
        resourceType: 'entity',
        resourceId: entityId,
        changes: { before: current as unknown as Record<string, unknown>, after: {} },
      });

      return ok({ id: entityId });
    });
  },
};
