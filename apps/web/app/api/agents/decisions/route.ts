/**
 * GET /api/agents/decisions → list decisions from MCv5
 */

import { NextRequest, NextResponse } from 'next/server';
import { getAgentsDb, isAgentsDbAvailable } from '@/lib/agents-db';
import type { Decision } from '@/lib/agents-db';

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
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit')) || 50, 200);
    const search = req.nextUrl.searchParams.get('search');

    let query = 'SELECT * FROM decisions';
    const params: unknown[] = [];

    if (search) {
      query += ' WHERE title LIKE ? OR outcome LIKE ? OR reasoning LIKE ?';
      const term = `%${search}%`;
      params.push(term, term, term);
    }

    query += ' ORDER BY created_at DESC LIMIT ?';
    params.push(limit);

    const decisions = db.prepare(query).all(...params) as Decision[];
    return NextResponse.json(decisions);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read decisions' },
      { status: 500 }
    );
  }
}
