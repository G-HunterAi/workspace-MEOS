/**
 * GET /api/hunter/learnings?limit=50
 * Returns session learnings ordered newest first.
 *
 * FIX #11 — limit param is now capped at 200 to prevent runaway queries.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client

export async function GET(req: NextRequest) {
  // FIX #11: cap limit — using `|| 50` so NaN from non-numeric input
  // falls back to 50 rather than removing the limit entirely.
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 50, 200);

  const { data, error } = await supabase
    .from("agent_learnings")
    .select("id, session_id, learned_at, category, what_worked, what_surprised, what_differently, tags")
    .order("learned_at", { ascending: false })
    .limit(limit);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}
