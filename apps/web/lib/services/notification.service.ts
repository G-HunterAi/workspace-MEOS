import { db } from '@meos/db';
import { notifications, notificationPreferences } from '@meos/db/src/schema';
import { eq, and, desc, count, inArray, sql } from 'drizzle-orm';
import type { EntityContext } from '@meos/types';
import { type ServiceResult, AppError, ok, err } from '@meos/types';
import type {
  CreateNotificationInput,
  UpdateNotificationPreferenceInput,
  MarkNotificationReadInput,
} from '@meos/validators';
import { withServiceHandler } from './with-service-handler';

type NotificationRow = typeof notifications.$inferSelect;
type PreferenceRow = typeof notificationPreferences.$inferSelect;

export const notificationService = {
  /**
   * List notifications for the current user.
   */
  async list(
    ctx: EntityContext,
    options: { unreadOnly?: boolean; limit?: number; offset?: number } = {},
  ): Promise<ServiceResult<{ items: NotificationRow[]; total: number; unreadCount: number }>> {
    return withServiceHandler('NotificationService', 'list', async () => {
      const { unreadOnly = false, limit = 25, offset = 0 } = options;

      const conditions = [
        eq(notifications.userId, ctx.userId),
        eq(notifications.organizationId, ctx.organizationId),
      ];

      if (unreadOnly) {
        conditions.push(eq(notifications.isRead, false));
      }

      const where = and(...conditions);

      const [totalResult] = await db
        .select({ value: count() })
        .from(notifications)
        .where(where);

      const [unreadResult] = await db
        .select({ value: count() })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, ctx.userId),
            eq(notifications.organizationId, ctx.organizationId),
            eq(notifications.isRead, false),
          ),
        );

      const items = await db
        .select()
        .from(notifications)
        .where(where)
        .orderBy(desc(notifications.createdAt))
        .limit(limit)
        .offset(offset);

      return ok({
        items,
        total: totalResult?.value ?? 0,
        unreadCount: unreadResult?.value ?? 0,
      });
    });
  },

  /**
   * Create a notification (called by other services via internal API).
   */
  async create(
    ctx: EntityContext,
    input: CreateNotificationInput,
  ): Promise<ServiceResult<NotificationRow>> {
    return withServiceHandler('NotificationService', 'create', async () => {
      // Check user notification preferences
      const [preference] = await db
        .select()
        .from(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.userId, input.userId),
            eq(notificationPreferences.notificationType, input.type),
          ),
        )
        .limit(1);

      // If user has opted out of this notification type entirely, skip
      if (preference?.channel === 'none') {
        return ok(null as unknown as NotificationRow); // Skipped — user opted out
      }

      const [created] = await db
        .insert(notifications)
        .values({
          organizationId: ctx.organizationId,
          userId: input.userId,
          entityId: input.entityId,
          title: input.title,
          body: input.body,
          type: input.type,
          actionUrl: input.actionUrl,
          metadata: input.metadata ?? {},
        })
        .returning();

      if (!created) {
        return err(AppError.internal('Failed to create notification'));
      }

      // TODO: If preference channel includes 'email', trigger email via @meos/email

      return ok(created);
    });
  },

  /**
   * Mark notifications as read.
   */
  async markRead(
    ctx: EntityContext,
    input: MarkNotificationReadInput,
  ): Promise<ServiceResult<{ count: number }>> {
    return withServiceHandler('NotificationService', 'markRead', async () => {
      const result = await db
        .update(notifications)
        .set({
          isRead: true,
          readAt: sql`NOW()`,
        })
        .where(
          and(
            inArray(notifications.id, input.ids),
            eq(notifications.userId, ctx.userId),
            eq(notifications.organizationId, ctx.organizationId),
            eq(notifications.isRead, false),
          ),
        )
        .returning({ id: notifications.id });

      return ok({ count: result.length });
    });
  },

  /**
   * Mark all notifications as read for the current user.
   */
  async markAllRead(ctx: EntityContext): Promise<ServiceResult<{ count: number }>> {
    return withServiceHandler('NotificationService', 'markAllRead', async () => {
      const result = await db
        .update(notifications)
        .set({
          isRead: true,
          readAt: sql`NOW()`,
        })
        .where(
          and(
            eq(notifications.userId, ctx.userId),
            eq(notifications.organizationId, ctx.organizationId),
            eq(notifications.isRead, false),
          ),
        )
        .returning({ id: notifications.id });

      return ok({ count: result.length });
    });
  },

  /**
   * Get notification preferences for the current user.
   */
  async getPreferences(ctx: EntityContext): Promise<ServiceResult<PreferenceRow[]>> {
    return withServiceHandler('NotificationService', 'getPreferences', async () => {
      const prefs = await db
        .select()
        .from(notificationPreferences)
        .where(eq(notificationPreferences.userId, ctx.userId));

      return ok(prefs);
    });
  },

  /**
   * Update a notification preference.
   */
  async updatePreference(
    ctx: EntityContext,
    input: UpdateNotificationPreferenceInput,
  ): Promise<ServiceResult<PreferenceRow>> {
    return withServiceHandler('NotificationService', 'updatePreference', async () => {
      // Upsert preference
      const [result] = await db
        .insert(notificationPreferences)
        .values({
          userId: ctx.userId,
          notificationType: input.notificationType,
          channel: input.channel,
        })
        .onConflictDoUpdate({
          target: [notificationPreferences.userId, notificationPreferences.notificationType],
          set: { channel: input.channel },
        })
        .returning();

      if (!result) {
        return err(AppError.internal('Failed to update preference'));
      }

      return ok(result);
    });
  },
};
