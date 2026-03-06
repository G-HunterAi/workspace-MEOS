/**
 * PATCH /api/hunter/tasks/[id]
 * Body: { status?, notes?, completed_at?, priority?, description? }
 *
 * FIX #5 (Rev 4) — status field is now validated against an allowlist before
 *                   being written to the DB. Previously any string value (e.g.
 *                   "wont_fix", "archived") passed through unchecked, hiding
 *                   the task from all standard queries that filter on
 *                   status IN ('pending','in_progress','blocked','done').
 *
 * FIX #11 (Rev 4) — Import ordering corrected: JSDoc first, then imports.
 *
 * FIX #3 (Rev 6) — priority field now validated to range 1–5. Previously any
 *                   integer wrote through; out-of-range priorities rendered with
 *                   missing/wrong styles and broke standard sort/filter assumptions.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

// FIX #5 — Same set as tasks/route.ts GET allowlist; keep in sync
const VALID_STATUSES = new Set(["pending", "in_progress", "blocked", "done"]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json().catch(() => ({}));
  const allowed = ["status", "notes", "completed_at", "priority", "description"];
  const updates: Record<string, unknown> = {};

  for (const key of allowed) {
    if (key in body) updates[key] = body[key];
  }

  // FIX #5 — Validate status value before accepting it
  if ("status" in updates) {
    if (!VALID_STATUSES.has(updates.status as string)) {
      return NextResponse.json(
        {
          error: `Invalid status "${updates.status}". Must be one of: ${[...VALID_STATUSES].join(", ")}`,
        },
        { status: 400 }
      );
    }
  }

  // FIX #3 (Rev 6) — Validate priority range (1–5).
  // Previously any integer wrote through. PRIORITY_STYLES in the UI has keys
  // 1–5 only; out-of-range values rendered with wrong/missing styling and were
  // invisible to all standard sort/filter logic that assumes priority ∈ {1,2,3,4,5}.
  if ("priority" in updates) {
    const p = Number(updates.priority);
    if (!Number.isInteger(p) || p < 1 || p > 5) {
      return NextResponse.json(
        { error: "priority must be an integer between 1 and 5" },
        { status: 400 }
      );
    }
    updates.priority = p;
  }

  // Auto-set completed_at when status → done
  if (updates.status === "done" && !updates.completed_at) {
    updates.completed_at = new Date().toISOString();
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("agent_tasks")
    .update(updates)
    .eq("id", params.id)
    .select()
    .single();

  if (error) {
    // PGRST116 = no rows matched the WHERE id = params.id (task not found)
    if (error.code === "PGRST116") {
      return NextResponse.json({ error: `Task ${params.id} not found` }, { status: 404 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json(data);
}
