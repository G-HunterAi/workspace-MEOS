/**
 * GET /api/hunter/session/current → latest session with element scores
 *
 * FIX #17 — Moved here from session/route.ts, which was at the wrong path.
 *            This file correctly serves GET /api/hunter/session/current.
 *
 * FIX #8 (Rev 7) — No-session state now returns null with HTTP 200 instead of
 *                   exposing Supabase's internal PGRST116 error message
 *                   ("JSON object requested, multiple (or no) rows returned").
 *                   On a fresh deployment with no sessions yet, .single() on an
 *                   empty table triggers PGRST116 which was previously forwarded
 *                   to the client. Callers (dashboard, context loader) already
 *                   handle null gracefully; they shouldn't need to parse internal
 *                   Supabase error codes.
 *
 * FIX #10 (Rev 8) — Deduplicate and sort nested agent_elements before returning.
 *                    PostgREST returns related rows in undefined order with no row
 *                    cap. For sessions with multiple element writes (e.g. elements
 *                    re-scored mid-session), the response included all rows unsorted.
 *                    Now only the most recent score per element is returned, sorted
 *                    newest-first — matching what the dashboard renders.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client

type ElementRow = { element: string; score: number; computed_at: string };

export async function GET() {
  const { data, error } = await supabase
    .from("agent_sessions")
    .select(`
      *,
      agent_elements(element, score, computed_at)
    `)
    .order("started_at", { ascending: false })
    .limit(1)
    .single();

  if (error) {
    // FIX #8 (Rev 7) — PGRST116 = no rows returned (empty table / no sessions yet).
    // Return null with 200 so the dashboard renders the "no session" state cleanly
    // rather than showing an opaque Supabase internal error string.
    if (error.code === "PGRST116") {
      return NextResponse.json(null, { status: 200 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // FIX #10 (Rev 8) — Deduplicate nested elements: keep only the most recent
  // score per element. PostgREST returns all rows with no ordering guarantee.
  // For sessions where elements are re-scored, the raw response contained stale
  // older values alongside the latest, so the dashboard could show the wrong score.
  if (data?.agent_elements && Array.isArray(data.agent_elements)) {
    const sorted = (data.agent_elements as ElementRow[])
      .slice()
      .sort((a, b) => new Date(b.computed_at).getTime() - new Date(a.computed_at).getTime());
    const seen = new Set<string>();
    data.agent_elements = sorted.filter((e) => {
      if (seen.has(e.element)) return false;
      seen.add(e.element);
      return true;
    });
  }

  return NextResponse.json(data);
}
