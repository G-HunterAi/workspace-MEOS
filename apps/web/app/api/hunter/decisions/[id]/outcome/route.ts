/**
 * PATCH /api/hunter/decisions/[id]/outcome
 * Body: { outcome: string, outcome_aligned?: boolean }
 *
 * FIX #6 — Added validation on the `outcome` field.
 *           Previously a PATCH {} (empty body) would write outcome: undefined → NULL,
 *           silently overwriting a previously logged outcome with nothing.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json().catch(() => ({}));

  // FIX #6 — Require a non-empty string outcome before touching the DB.
  if (!body.outcome || typeof body.outcome !== "string" || !body.outcome.trim()) {
    return NextResponse.json(
      { error: "outcome is required and must be a non-empty string" },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("agent_decisions")
    .update({
      outcome: body.outcome.trim(),
      outcome_aligned: body.outcome_aligned ?? null,
      outcome_logged_at: new Date().toISOString(),
    })
    .eq("id", params.id)
    .select()
    .single();

  if (error) {
    // PGRST116 = no rows matched WHERE id = params.id (decision not found)
    if (error.code === "PGRST116") {
      return NextResponse.json({ error: `Decision ${params.id} not found` }, { status: 404 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json(data);
}
