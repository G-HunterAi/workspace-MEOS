/**
 * PATCH /api/agents/tasks/[id] → update task status
 */

import { NextRequest, NextResponse } from 'next/server';
import Database from 'better-sqlite3';
import path from 'path';
import os from 'os';
import fs from 'fs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DB_PATH = path.join(os.homedir(), '.mission-control', 'mc.db');
const VALID_STATUSES = new Set(['backlog', 'in_progress', 'review', 'done']);

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!fs.existsSync(DB_PATH)) {
    return NextResponse.json(
      { error: 'Mission Control database not found' },
      { status: 503 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));

    if (body.status && !VALID_STATUSES.has(body.status)) {
      return NextResponse.json(
        { error: `Invalid status. Valid: ${[...VALID_STATUSES].join(', ')}` },
        { status: 400 }
      );
    }

    // Open writable for updates
    const db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');

    const setClauses: string[] = [];
    const values: unknown[] = [];

    if (body.status) {
      setClauses.push('status = ?');
      values.push(body.status);
      if (body.status === 'done') {
        setClauses.push('completed_at = ?');
        values.push(new Date().toISOString());
      }
    }

    if (body.assigned_to !== undefined) {
      setClauses.push('assigned_to = ?');
      values.push(body.assigned_to);
    }

    if (body.priority !== undefined) {
      setClauses.push('priority = ?');
      values.push(body.priority);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    values.push(id);
    const result = db.prepare(
      `UPDATE tasks SET ${setClauses.join(', ')} WHERE id = ?`
    ).run(...values);

    db.close();

    if (result.changes === 0) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update task' },
      { status: 500 }
    );
  }
}
