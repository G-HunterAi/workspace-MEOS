import { getRedis } from './redis';

/**
 * Cache-aside pattern implementation.
 * Check cache → miss → call loader → populate cache → return.
 */
export async function cacheAside<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<T> {
  const redis = getRedis();

  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) {
        return JSON.parse(cached) as T;
      }
    } catch {
      // Cache read failed, fall through to loader
    }
  }

  // Cache miss — load from source
  const data = await loader();

  // Populate cache (fire-and-forget)
  if (redis) {
    redis.set(key, JSON.stringify(data), 'EX', ttlSeconds).catch(() => {
      // Ignore cache write failures
    });
  }

  return data;
}

/**
 * Invalidate cache keys matching a pattern.
 * Use after mutations to keep cache fresh.
 * Uses SCAN cursor loop (non-blocking) instead of KEYS (O(N) blocking).
 */
export async function invalidateCache(pattern: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    const keysToDelete: string[] = [];
    let cursor = '0';

    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', '100');
      cursor = nextCursor;
      keysToDelete.push(...keys);
    } while (cursor !== '0');

    if (keysToDelete.length > 0) {
      await redis.del(...keysToDelete);
    }
  } catch {
    // Ignore cache invalidation failures
  }
}

/**
 * Delete a specific cache key.
 */
export async function deleteCache(key: string): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    await redis.del(key);
  } catch {
    // Ignore
  }
}

// ── Cache key builders ──

export const cacheKeys = {
  entityContext: (orgId: string, entityId: string, userId: string) =>
    `ctx:${orgId}:${entityId}:${userId}`,
  userPermissions: (userId: string, entityId: string) =>
    `perms:${userId}:${entityId}`,
  dashboard: (entityId: string, widget: string) =>
    `dash:${entityId}:${widget}`,
  chartOfAccounts: (entityId: string) =>
    `coa:${entityId}`,
  planLimits: (orgId: string) =>
    `plan:${orgId}`,
  exchangeRate: (from: string, to: string) =>
    `fx:${from}:${to}`,
  idempotency: (key: string) =>
    `idem:${key}`,
} as const;
