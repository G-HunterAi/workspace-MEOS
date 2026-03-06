import { getRedis } from '@/lib/utils/redis';

interface RateLimitConfig {
  maxRequests: number;
  windowSeconds: number;
}

interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number; // Unix timestamp
  retryAfter?: number; // Seconds until reset
}

const DEFAULT_CONFIG: RateLimitConfig = {
  maxRequests: 60,
  windowSeconds: 60,
};

/**
 * Check rate limit for a given key using Redis sliding window.
 */
export async function checkRateLimit(
  key: string,
  config: RateLimitConfig = DEFAULT_CONFIG,
): Promise<RateLimitResult> {
  const redis = getRedis();

  // If Redis is not available, allow the request (fail open)
  if (!redis) {
    return { allowed: true, remaining: config.maxRequests, resetAt: 0 };
  }

  const now = Math.floor(Date.now() / 1000);
  const windowStart = now - config.windowSeconds;
  const redisKey = `ratelimit:${key}`;

  try {
    // Use a pipeline for atomic operations
    const pipeline = redis.pipeline();

    // Remove expired entries
    pipeline.zremrangebyscore(redisKey, 0, windowStart);

    // Count current window entries
    pipeline.zcard(redisKey);

    // Add current request
    pipeline.zadd(redisKey, now, `${now}:${Math.random().toString(36).slice(2)}`);

    // Set expiry on the key
    pipeline.expire(redisKey, config.windowSeconds);

    const results = await pipeline.exec();

    // zcard result is at index 1
    const currentCount = (results?.[1]?.[1] as number) ?? 0;
    const resetAt = now + config.windowSeconds;

    if (currentCount >= config.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetAt,
        retryAfter: config.windowSeconds,
      };
    }

    return {
      allowed: true,
      remaining: config.maxRequests - currentCount - 1,
      resetAt,
    };
  } catch {
    // If Redis fails, fail open
    return { allowed: true, remaining: config.maxRequests, resetAt: 0 };
  }
}

/**
 * Build rate limit headers for the response.
 */
export function rateLimitHeaders(result: RateLimitResult, config: RateLimitConfig): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(config.maxRequests),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(result.resetAt),
  };

  if (result.retryAfter) {
    headers['Retry-After'] = String(result.retryAfter);
  }

  return headers;
}
