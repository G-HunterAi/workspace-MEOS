import { db } from '@meos/db';
import { idempotencyKeys } from '@meos/db/src/schema';
import { eq, and, gt } from 'drizzle-orm';
import { getRedis } from '@/lib/utils/redis';
import { cacheKeys } from '@/lib/utils/cache';

const DEFAULT_TTL_HOURS = 24;

interface IdempotencyResult {
  responseStatus: number;
  responseBody: unknown;
}

export const idempotencyService = {
  /**
   * Check if an idempotency key has already been used.
   * Scoped by key + org + user + endpoint to prevent cross-user response leakage.
   * Returns the cached response if it exists, null otherwise.
   */
  async check(
    key: string,
    organizationId: string,
    userId: string,
    endpoint: string,
  ): Promise<IdempotencyResult | null> {
    // Build a composite cache key scoped to user + endpoint
    const compositeKey = `${key}:${organizationId}:${userId}:${endpoint}`;

    // Try Redis first (faster)
    const redis = getRedis();
    if (redis) {
      try {
        const cached = await redis.get(cacheKeys.idempotency(compositeKey));
        if (cached) {
          return JSON.parse(cached) as IdempotencyResult;
        }
      } catch {
        // Fall through to DB check
      }
    }

    // Check database — scoped by key + org + user + endpoint
    const [existing] = await db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.key, key),
          eq(idempotencyKeys.organizationId, organizationId),
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.endpoint, endpoint),
          gt(idempotencyKeys.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (existing) {
      const result: IdempotencyResult = {
        responseStatus: existing.responseStatus,
        responseBody: existing.responseBody,
      };

      // Re-populate Redis cache
      if (redis) {
        const ttl = Math.max(
          0,
          Math.floor(((existing.expiresAt?.getTime() ?? 0) - Date.now()) / 1000),
        );
        if (ttl > 0) {
          redis.set(cacheKeys.idempotency(compositeKey), JSON.stringify(result), 'EX', ttl).catch(() => {});
        }
      }

      return result;
    }

    return null;
  },

  /**
   * Store an idempotency key with its response.
   */
  async store(
    key: string,
    organizationId: string,
    userId: string,
    endpoint: string,
    responseStatus: number,
    responseBody: unknown,
    ttlHours: number = DEFAULT_TTL_HOURS,
  ): Promise<void> {
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    await db.insert(idempotencyKeys).values({
      key,
      organizationId,
      userId,
      endpoint,
      responseStatus,
      responseBody,
      expiresAt,
    }).onConflictDoNothing();

    // Also cache in Redis with composite key
    const compositeKey = `${key}:${organizationId}:${userId}:${endpoint}`;
    const redis = getRedis();
    if (redis) {
      const result: IdempotencyResult = { responseStatus, responseBody };
      redis
        .set(cacheKeys.idempotency(compositeKey), JSON.stringify(result), 'EX', ttlHours * 3600)
        .catch(() => {});
    }
  },

  /**
   * Clean up expired idempotency keys (run on a schedule).
   */
  async cleanup(): Promise<number> {
    const { lt } = await import('drizzle-orm');
    const result = await db
      .delete(idempotencyKeys)
      .where(lt(idempotencyKeys.expiresAt, new Date()))
      .returning({ key: idempotencyKeys.key });
    return result.length;
  },
};
