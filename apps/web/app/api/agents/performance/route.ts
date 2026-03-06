/**
 * GET /api/agents/performance → performance summary per agent
 */

import { NextResponse } from 'next/server';
import { getAgentsDb, isAgentsDbAvailable } from '@/lib/agents-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface PerformanceSummary {
  agent_id: string;
  agent_name: string;
  avg_quality: number;
  total_tasks_completed: number;
  latest_score: number;
  last_logged: string;
}

export async function GET() {
  if (!isAgentsDbAvailable()) {
    return NextResponse.json(
      { error: 'Mission Control database not found' },
      { status: 503 }
    );
  }

  try {
    const db = getAgentsDb();
    const summary = db.prepare(`
      SELECT
        p.agent_id,
        a.name as agent_name,
        ROUND(AVG(p.quality_score), 2) as avg_quality,
        SUM(p.tasks_completed) as total_tasks_completed,
        (SELECT quality_score FROM performance_logs p2
         WHERE p2.agent_id = p.agent_id
         ORDER BY p2.logged_at DESC LIMIT 1) as latest_score,
        MAX(p.logged_at) as last_logged
      FROM performance_logs p
      LEFT JOIN agents a ON a.id = p.agent_id
      GROUP BY p.agent_id
      ORDER BY avg_quality DESC
    `).all() as PerformanceSummary[];

    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read performance data' },
      { status: 500 }
    );
  }
}
