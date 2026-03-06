/**
 * POST /api/hunter/session/[id]/end
 *
 * FIX #11 (Rev 4) — Import ordering corrected: JSDoc first, then imports.
 *
 * FIX #4 (Rev 6) — summary is now only included in the UPDATE when the POST body
 *                   explicitly contains the field. Previously `summary: body.summary ?? null`
 *                   always wrote to the DB — so `POST /session/{id}/end {}` (just to set
 *                   ended_at) would overwrite an existing session summary with NULL.
 *
 * FIX #4 (Rev 8) — Session-not-found now returns 404 with a clear message instead of
 *                   exposing Supabase's internal PGRST116 error string. Mirrors the same
 *                   fix applied to session/current in Rev 7.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json().catch(() => ({}));

  // FIX #4 (Rev 6) — Build update payload conditionally so callers that
  // POST only to set ended_at don't accidentally NULL an existing summary.
  const updates: Record<string, unknown> = {
    ended_at: new Date().toISOString(),
  };
  if ("summary" in body) {
    updates.summary = body.summary ?? null;
  }

  const { data, error } = await supabase
    .from("agent_sessions")
    .update(updates)
    .eq("id", params.id)
    .select()
    .single();

  if (error) {
    // FIX #4 (Rev 8) — PGRST116 = no rows matched the WHERE id = params.id.
    // This means the session doesn't exist or was already deleted.
    if (error.code === "PGRST116") {
      return NextResponse.json(
        { error: `Session ${params.id} not found` },
        { status: 404 }
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(data);
}
