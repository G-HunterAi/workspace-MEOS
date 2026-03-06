import { db } from '@meos/db';
import { organizations, orgMemberships, users, entities, planLimits } from '@meos/db/src/schema';
import { eq, and, isNull, count } from 'drizzle-orm';
import type { EntityContext } from '@meos/types';
import { type ServiceResult, AppError, ok, err } from '@meos/types';
import type { UpdateOrganizationInput, InviteMemberInput, UpdateMemberRoleInput } from '@meos/validators';
import { auditService } from './audit.service';
import { withServiceHandler } from './with-service-handler';

type OrgRow = typeof organizations.$inferSelect;
type MemberRow = typeof orgMemberships.$inferSelect;

export const organizationService = {
  /**
   * Get the current organization details.
   */
  async getCurrent(ctx: EntityContext): Promise<ServiceResult<OrgRow>> {
    return withServiceHandler('OrganizationService', 'getCurrent', async () => {
      const [org] = await db
        .select()
        .from(organizations)
        .where(
          and(
            eq(organizations.id, ctx.organizationId),
            isNull(organizations.deletedAt),
          ),
        )
        .limit(1);

      if (!org) {
        return err(AppError.notFound('Organization', ctx.organizationId));
      }

      return ok(org);
    });
  },

  /**
   * Update organization settings.
   */
  async update(
    ctx: EntityContext,
    input: UpdateOrganizationInput,
  ): Promise<ServiceResult<OrgRow>> {
    return withServiceHandler('OrganizationService', 'update', async () => {
      const [current] = await db
        .select()
        .from(organizations)
        .where(
          and(
            eq(organizations.id, ctx.organizationId),
            isNull(organizations.deletedAt),
          ),
        )
        .limit(1);

      if (!current) {
        return err(AppError.notFound('Organization', ctx.organizationId));
      }

      // Check slug uniqueness if changing (exclude soft-deleted orgs)
      if (input.slug && input.slug !== current.slug) {
        const [slugConflict] = await db
          .select({ id: organizations.id })
          .from(organizations)
          .where(
            and(
              eq(organizations.slug, input.slug),
              isNull(organizations.deletedAt),
            ),
          )
          .limit(1);

        if (slugConflict) {
          return err(AppError.conflict(`Slug "${input.slug}" is already taken`));
        }
      }

      const [updated] = await db
        .update(organizations)
        .set({
          ...(input.name && { name: input.name }),
          ...(input.slug && { slug: input.slug }),
          ...(input.defaultCurrency && { defaultCurrency: input.defaultCurrency }),
          ...(input.settings && { settings: input.settings }),
        })
        .where(eq(organizations.id, ctx.organizationId))
        .returning();

      if (!updated) {
        return err(AppError.internal('Failed to update organization'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'organization',
        resourceId: ctx.organizationId,
        changes: {
          before: current as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        },
      });

      return ok(updated);
    });
  },

  /**
   * List organization members with their roles.
   */
  async listMembers(ctx: EntityContext): Promise<ServiceResult<Array<MemberRow & { user: typeof users.$inferSelect }>>> {
    return withServiceHandler('OrganizationService', 'listMembers', async () => {
      const members = await db
        .select({
          id: orgMemberships.id,
          organizationId: orgMemberships.organizationId,
          userId: orgMemberships.userId,
          role: orgMemberships.role,
          createdAt: orgMemberships.createdAt,
          updatedAt: orgMemberships.updatedAt,
          user: {
            id: users.id,
            clerkUserId: users.clerkUserId,
            email: users.email,
            fullName: users.fullName,
            avatarUrl: users.avatarUrl,
            timezone: users.timezone,
            locale: users.locale,
            preferences: users.preferences,
            createdAt: users.createdAt,
            updatedAt: users.updatedAt,
            deletedAt: users.deletedAt,
          },
        })
        .from(orgMemberships)
        .innerJoin(users, eq(orgMemberships.userId, users.id))
        .where(eq(orgMemberships.organizationId, ctx.organizationId));

      return ok(members as unknown as Array<MemberRow & { user: typeof users.$inferSelect }>);
    });
  },

  /**
   * Update a member's role.
   */
  async updateMemberRole(
    ctx: EntityContext,
    memberId: string,
    input: UpdateMemberRoleInput,
  ): Promise<ServiceResult<MemberRow>> {
    return withServiceHandler('OrganizationService', 'updateMemberRole', async () => {
      const [member] = await db
        .select()
        .from(orgMemberships)
        .where(
          and(
            eq(orgMemberships.id, memberId),
            eq(orgMemberships.organizationId, ctx.organizationId),
          ),
        )
        .limit(1);

      if (!member) {
        return err(AppError.notFound('Member', memberId));
      }

      // Prevent removing the last owner
      if (member.role === 'owner' && input.role !== 'owner') {
        const [ownerCount] = await db
          .select({ value: count() })
          .from(orgMemberships)
          .where(
            and(
              eq(orgMemberships.organizationId, ctx.organizationId),
              eq(orgMemberships.role, 'owner'),
            ),
          );

        if (ownerCount && ownerCount.value <= 1) {
          return err(AppError.conflict('Cannot remove the last owner of the organization'));
        }
      }

      const [updated] = await db
        .update(orgMemberships)
        .set({ role: input.role })
        .where(eq(orgMemberships.id, memberId))
        .returning();

      if (!updated) {
        return err(AppError.internal('Failed to update member role'));
      }

      await auditService.log(ctx, {
        action: 'update',
        resourceType: 'org_membership',
        resourceId: memberId,
        changes: {
          before: { role: member.role },
          after: { role: updated.role },
        },
      });

      return ok(updated);
    });
  },

  /**
   * Get organization usage stats for plan limit checks.
   */
  async getUsageStats(ctx: EntityContext): Promise<ServiceResult<{
    entityCount: number;
    userCount: number;
    plan: typeof planLimits.$inferSelect | null;
  }>> {
    return withServiceHandler('OrganizationService', 'getUsageStats', async () => {
      const [entityCount] = await db
        .select({ value: count() })
        .from(entities)
        .where(
          and(
            eq(entities.organizationId, ctx.organizationId),
            isNull(entities.deletedAt),
          ),
        );

      const [userCount] = await db
        .select({ value: count() })
        .from(orgMemberships)
        .where(eq(orgMemberships.organizationId, ctx.organizationId));

      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1);

      let plan = null;
      if (org) {
        const [planResult] = await db
          .select()
          .from(planLimits)
          .where(eq(planLimits.plan, org.plan))
          .limit(1);
        plan = planResult ?? null;
      }

      return ok({
        entityCount: entityCount?.value ?? 0,
        userCount: userCount?.value ?? 0,
        plan,
      });
    });
  },
};
