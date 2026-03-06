import Redis from 'ioredis';

let redis: Redis | null = null;

/**
 * Get the shared Redis client instance.
 * Returns null if REDIS_URL is not configured (graceful degradation).
 */
export function getRedis(): Redis | null {
  if (redis) return redis;

  const url = process.env.REDIS_URL;
  if (!url) {
    console.warn('[Redis] REDIS_URL not set — caching and rate limiting disabled');
    return null;
  }

  try {
    redis = new Redis(url, {
      maxRetriesPerRequest: 3,
      retryStrategy(times) {
        if (times > 3) return null; // Stop retrying after 3 attempts
        return Math.min(times * 200, 2000);
      },
      lazyConnect: true,
    });

    redis.on('error', (err) => {
      console.error('[Redis] Connection error:', err.message);
    });

    redis.on('connect', () => {
      console.log('[Redis] Connected');
    });

    void redis.connect().catch(() => {
      console.warn('[Redis] Failed to connect — operating without cache');
      redis = null;
    });

    return redis;
  } catch {
    console.warn('[Redis] Failed to initialize — operating without cache');
    return null;
  }
}

/**
 * Close the Redis connection (for graceful shutdown / tests).
 */
export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
  }
}
