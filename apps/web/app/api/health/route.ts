import { NextResponse } from 'next/server';
import { testConnection } from '@meos/db';
import { getRedis } from '@/lib/utils/redis';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface ServiceStatus {
  status: 'ok' | 'error';
  latencyMs?: number;
  error?: string;
}

export async function GET() {
  const start = Date.now();
  const services: Record<string, ServiceStatus> = {};

  // Check PostgreSQL
  const dbStart = Date.now();
  try {
    const connected = await testConnection();
    services.database = {
      status: connected ? 'ok' : 'error',
      latencyMs: Date.now() - dbStart,
      ...(connected ? {} : { error: 'Connection failed' }),
    };
  } catch (err) {
    services.database = {
      status: 'error',
      latencyMs: Date.now() - dbStart,
      error: err instanceof Error ? err.message : 'Unknown error',
    };
  }

  // Check Redis
  const redisStart = Date.now();
  const redis = getRedis();
  if (redis) {
    try {
      await redis.ping();
      services.redis = { status: 'ok', latencyMs: Date.now() - redisStart };
    } catch (err) {
      services.redis = {
        status: 'error',
        latencyMs: Date.now() - redisStart,
        error: err instanceof Error ? err.message : 'Unknown error',
      };
    }
  } else {
    services.redis = { status: 'error', error: 'Not configured' };
  }

  // Check Typesense
  const tsStart = Date.now();
  const tsHost = process.env.TYPESENSE_HOST;
  const tsPort = process.env.TYPESENSE_PORT;
  const tsProtocol = process.env.TYPESENSE_PROTOCOL ?? 'http';
  if (tsHost && tsPort) {
    try {
      const res = await fetch(`${tsProtocol}://${tsHost}:${tsPort}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      services.typesense = {
        status: res.ok ? 'ok' : 'error',
        latencyMs: Date.now() - tsStart,
      };
    } catch {
      services.typesense = {
        status: 'error',
        latencyMs: Date.now() - tsStart,
        error: 'Connection failed',
      };
    }
  } else {
    services.typesense = { status: 'error', error: 'Not configured' };
  }

  // Overall status
  const allOk = Object.values(services).every((s) => s.status === 'ok');
  const overallStatus = allOk ? 'ok' : 'degraded';

  return NextResponse.json(
    {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version ?? '0.1.0',
      uptime: process.uptime(),
      totalLatencyMs: Date.now() - start,
      services,
    },
    { status: allOk ? 200 : 503 },
  );
}
