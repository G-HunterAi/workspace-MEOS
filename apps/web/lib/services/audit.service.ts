import { db } from '@meos/db';
import { auditLog } from '@meos/db/src/schema';
import type { EntityContext, AuditPayload } from '@meos/types';

/**
 * Audit Service — logs all mutations for compliance and debugging.
 *
 * Usage from any stream:
 *   import { auditService } from '@/lib/services/audit.service';
 *   await auditService.log(ctx, {
 *     action: 'create',
 *     resourceType: 'journal_entry',
 *     resourceId: entry.id,
 *     changes: { before: {}, after: entry },
 *   });
 */
export const auditService = {
  /**
   * Log an audit event.
   * This is fire-and-forget — audit log failures should never block business logic.
   */
  async log(
    ctx: EntityContext,
    payload: AuditPayload,
    meta?: {
      ipAddress?: string;
      userAgent?: string;
      requestId?: string;
    },
  ): Promise<void> {
    try {
      await db.insert(auditLog).values({
        organizationId: ctx.organizationId,
        entityId: ctx.entityId || null,
        userId: ctx.userId,
        impersonatedBy: ctx.impersonatedBy ?? null,
        action: payload.action,
        resourceType: payload.resourceType,
        resourceId: payload.resourceId,
        changes: payload.changes ?? null,
        ipAddress: meta?.ipAddress ?? null,
        userAgent: meta?.userAgent ?? null,
        requestId: meta?.requestId ?? null,
      });
    } catch (error) {
      // Never throw from audit logging — log the failure and move on
      console.error('[AuditService] Failed to write audit log:', error);
    }
  },

  /**
   * Query audit logs for a resource.
   */
  async getForResource(
    organizationId: string,
    resourceType: string,
    resourceId: string,
    limit = 50,
  ) {
    const { eq, and, desc } = await import('drizzle-orm');
    return db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.organizationId, organizationId),
          eq(auditLog.resourceType, resourceType),
          eq(auditLog.resourceId, resourceId),
        ),
      )
      .orderBy(desc(auditLog.createdAt))
      .limit(limit);
  },

  /**
   * Query audit logs for an entity.
   */
  async getForEntity(
    organizationId: string,
    entityId: string,
    options: { limit?: number; offset?: number } = {},
  ) {
    const { eq, and, desc } = await import('drizzle-orm');
    const { limit = 50, offset = 0 } = options;
    return db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.organizationId, organizationId),
          eq(auditLog.entityId, entityId),
        ),
      )
      .orderBy(desc(auditLog.createdAt))
      .limit(limit)
      .offset(offset);
  },
};
