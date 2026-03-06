/**
 * GET /api/agents/events → last 50 events for live feed
 */

import { NextRequest, NextResponse } from 'next/server';
import { getAgentsDb, isAgentsDbAvailable } from '@/lib/agents-db';
import type { AgentEvent } from '@/lib/agents-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!isAgentsDbAvailable()) {
    return NextResponse.json(
      { error: 'Mission Control database not found' },
      { status: 503 }
    );
  }

  try {
    const db = getAgentsDb();
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit')) || 50, 100);
    const since = req.nextUrl.searchParams.get('since');

    let query = 'SELECT * FROM events';
    const params: unknown[] = [];

    if (since) {
      query += ' WHERE created_at > ?';
      params.push(since);
    }

    query += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const events = db.prepare(query).all(...params) as AgentEvent[];
    return NextResponse.json(events);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read events' },
      { status: 500 }
    );
  }
}
