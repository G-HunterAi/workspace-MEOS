/**
 * GET  /api/agents/tasks?status=...&priority=...&assigned_to=... → task list
 */

import { NextRequest, NextResponse } from 'next/server';
import { getAgentsDb, isAgentsDbAvailable } from '@/lib/agents-db';
import type { AgentTask } from '@/lib/agents-db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID_STATUSES = new Set(['backlog', 'in_progress', 'review', 'done']);

export async function GET(req: NextRequest) {
  if (!isAgentsDbAvailable()) {
    return NextResponse.json(
      { error: 'Mission Control database not found' },
      { status: 503 }
    );
  }

  try {
    const db = getAgentsDb();
    const statusParam = req.nextUrl.searchParams.get('status');
    const priorityParam = req.nextUrl.searchParams.get('priority');
    const assignedTo = req.nextUrl.searchParams.get('assigned_to');
    const limit = Math.min(Number(req.nextUrl.searchParams.get('limit')) || 100, 500);

    let query = 'SELECT * FROM tasks WHERE 1=1';
    const params: unknown[] = [];

    if (statusParam && statusParam !== 'all') {
      const statuses = statusParam.split(',').map(s => s.trim()).filter(s => VALID_STATUSES.has(s));
      if (statuses.length > 0) {
        query += ` AND status IN (${statuses.map(() => '?').join(',')})`;
        params.push(...statuses);
      }
    }

    if (priorityParam) {
      query += ' AND priority = ?';
      params.push(priorityParam);
    }

    if (assignedTo) {
      query += ' AND assigned_to = ?';
      params.push(assignedTo);
    }

    query += ' ORDER BY priority ASC, created_at DESC LIMIT ?';
    params.push(limit);

    const tasks = db.prepare(query).all(...params) as AgentTask[];
    return NextResponse.json(tasks);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to read tasks' },
      { status: 500 }
    );
  }
}
