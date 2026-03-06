import { db } from '@meos/db';
import { entityMemberships, orgMemberships, users } from '@meos/db/src/schema';
import { eq, and, count } from 'drizzle-orm';
import type { EntityContext, EntityRole } from '@meos/types';
import { type ServiceResult, AppError, ok, err } from '@meos/types';
import { auditService } from './audit.service';
import { withServiceHandler } from './with-service-handler';

type MembershipRow = typeof entityMemberships.$inferSelect;

interface MemberWithUser extends MembershipRow {
  user: {
    id: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
  };
}

export const entityMembershipService = {
  /**
   * List members of an entity.
   */
  async list(ctx: EntityContext): Promise<ServiceResult<MemberWithUser[]>> {
    return withServiceHandler('EntityMembershipService', 'list', async () => {
      const members = await db
        .select({
          id: entityMemberships.id,
          organizationId: entityMemberships.organizationId,
          entityId: entityMemberships.entityId,
          userId: entityMemberships.userId,
          role: entityMemberships.role,
          createdAt: entityMemberships.createdAt,
          updatedAt: entityMemberships.updatedAt,
          user: {
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            avatarUrl: users.avatarUrl,
          },
        })
        .from(entityMemberships)
        .innerJoin(users, eq(entityMemberships.userId, users.id))
        .where(eq(entityMemberships.entityId, ctx.entityId));

      return ok(members as unknown as MemberWithUser[]);
    });
  },

  /**
   * Add a member to an entity.
   */
  async add(
    ctx: EntityContext,
    userId: string,
    role: EntityRole,
  ): Promise<ServiceResult<MembershipRow>> {
    return withServiceHandler('EntityMembershipService', 'add', async () => {
      // Check if user exists
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        return err(AppError.notFound('User', userId));
      }

      // CRITICAL: Verify user is a member of the same organization
      const [orgMember] = await db
        .select({ id: orgMemberships.id })
        .from(orgMemberships)
        .where(
          and(
            eq(orgMemberships.organizationId, ctx.organizationId),
            eq(orgMemberships.userId, userId),
          ),
        )
        .limit(1);

      if (!orgMember) {
        return err(AppError.badRequest('User must be a member of the organization before being added to an entity'));
      }

      // Check if already a member
      const [existing] = await db
        .select({ id: entityMemberships.id })
        .from(entityMemberships)
        .where(
          and(
            eq(entityMemberships.entityId, ctx.entityId),
            eq(entityMemberships.userId, userId),
          ),
        )
        .limit(1);

      if (existing) {
        return err(AppError.conflict('User is already a member of this entity'));
      }

      const [created] = await db
        .insert(entityMemberships)
        .values({
          organizationId: ctx.organizationId,
          entityId: ctx.entityId,
          userId,
          role,
        })
        .returning();

      if (!created) {
        return err(AppError.internal('Failed to add entity member'));
      }

      await auditService.log(ctx, {
        action: 'create',
        resourceType: 'entity_membership',
        resourceId: created.id,
        changes: { before: {}, after: { userId, role } },
      });

      return ok(created);
    });
  },

  /**
   * Update a member's entity role.
   */
  async updateRole(
    ctx: EntityContext,
    membershipId: string,
    role: EntityRole,
  ): Promise<ServiceResult<MembershipRow>> {
    return withServiceHandler('EntityMembershipService', 'updateRole', async () => {
      const [current] = await db
        .select()
        .from(entityMemberships)
        .where(
          and(
            eq(entityMemberships.id, membershipId),
            eq(entityMemberships.entityId, ctx.entityId),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Entity membership', membershipId));
      }

      // Prevent removing the last entity_admin
      if (current.role === 'entity_admin' && role !== 'entity_admin') {
        const [adminCount] = await db
          .select({ value: count() })
          .from(entityMemberships)
          .where(
            and(
              eq(entityMemberships.entityId, ctx.entityId),
              eq(entityMemberships.role, 'entity_admin'),
            ),
          );

        if (adminCount && adminCount.value <= 1) {
          return err(AppError.conflict('Cannot remove the last entity admin'));
        }
      }

      const [updated] = await db
        .update(entityMemberships)
        .set({ role })
        .where(eq(entityMemberships.id, membershipId))
        .returning();

      if (!updated) {
        return err(AppError.internal('Failed to update entity member role'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'entity_membership',
        resourceId: membershipId,
        changes: { before: { role: current.role }, after: { role } },
      });

      return ok(updated);
    });
  },

  /**
   * Remove a member from an entity.
   */
  async remove(
    ctx: EntityContext,
    membershipId: string,
  ): Promise<ServiceResult<{ id: string }>> {
    return withServiceHandler('EntityMembershipService', 'remove', async () => {
      const [current] = await db
        .select()
        .from(entityMemberships)
        .where(
          and(
            eq(entityMemberships.id, membershipId),
            eq(entityMemberships.entityId, ctx.entityId),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Entity membership', membershipId));
      }

      // Prevent removing the last entity_admin
      if (current.role === 'entity_admin') {
        const [adminCount] = await db
          .select({ value: count() })
          .from(entityMemberships)
          .where(
            and(
              eq(entityMemberships.entityId, ctx.entityId),
              eq(entityMemberships.role, 'entity_admin'),
            ),
          );

        if (adminCount && adminCount.value <= 1) {
          return err(AppError.conflict('Cannot remove the last entity admin'));
        }
      }

      await db
        .delete(entityMemberships)
        .where(eq(entityMemberships.id, membershipId));

      await auditService.log(ctx, {
        action: 'delete',
        resourceType: 'entity_membership',
        resourceId: membershipId,
        changes: { before: { userId: current.userId, role: current.role }, after: {} },
      });

      return ok({ id: membershipId });
    });
  },
};
