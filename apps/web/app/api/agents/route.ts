/**
 * GET /api/agents → list all agents from MCv5 SQLite
 */

import { NextResponse } from 'next/server';
import { getAgentsDb, isAgentsDbAvailable } from '@/lib/agents-db';
import type { Agent } from '@/lib/agents-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  if (!isAgentsDbAvailable()) {
    return NextResponse.json(
      { error: 'Mission Control database not found' },
      { status: 503 }
    );
  }

  try {
    const db = getAgentsDb();
    const agents = db.prepare('SELECT * FROM agents ORDER BY name').all() as Agent[];
    return NextResponse.json(agents);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read agents' },
      { status: 500 }
    );
  }
}
