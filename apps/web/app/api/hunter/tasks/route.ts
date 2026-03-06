/**
 * GET  /api/hunter/tasks?status=pending&limit=50 → task list
 * POST /api/hunter/tasks                          → create task
 *
 * FIX #12 — status param validated against allowlist.
 * FIX #2  — GET now applies a .limit() cap (was: unlimited — would grow forever
 *            as completed tasks accumulated, eventually causing slow / rate-limited queries).
 * FIX #4 (Rev 7) — POST now validates priority (type + range 1–5) to match the
 *                   PATCH endpoint validation added in Rev 6. Previously body.priority
 *                   was passed through with `?? 3` only, so strings like "high" or
 *                   out-of-range integers wrote through without error.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";
import { randomUUID } from "crypto";

const VALID_STATUSES = new Set(["pending", "in_progress", "blocked", "done"]);

export async function GET(req: NextRequest) {
  const statusParam = req.nextUrl.searchParams.get("status") ?? "pending";

  // Validate status values against allowlist
  const statuses =
    statusParam === "all"
      ? [...VALID_STATUSES]
      : statusParam.split(",").filter((s: string) => VALID_STATUSES.has(s.trim())).map((s: string) => s.trim());

  if (statuses.length === 0) {
    return NextResponse.json(
      { error: `Invalid status. Valid values: ${[...VALID_STATUSES].join(", ")}, all` },
      { status: 400 }
    );
  }

  // FIX #2 — Apply a row limit. Default 50 for active queues; caller can request up to 200.
  // Without this, ?status=done returns every completed task ever — growing indefinitely.
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 50, 200);

  const { data, error } = await supabase
    .from("agent_tasks")
    .select("*")
    .in("status", statuses)
    .order("priority", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(limit); // FIX #2: was missing entirely

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }

  // FIX #4 (Rev 7) — Validate priority: must be integer 1–5.
  // PATCH already validates this (Rev 6). POST was missing the same guard,
  // allowing strings like "high" or out-of-range numbers to write through.
  const rawPriority = body.priority ?? 3;
  const priority = Number(rawPriority);
  if (!Number.isInteger(priority) || priority < 1 || priority > 5) {
    return NextResponse.json(
      { error: "priority must be an integer between 1 and 5" },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("agent_tasks")
    .insert({
      id: randomUUID(),
      title: body.title,
      description: body.description ?? null,
      priority,  // FIX #4: use validated integer, not raw body.priority
      project: body.project ?? null,
      due_at: body.due_at ?? null,
      status: "pending",
      owner: "hunter",
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
