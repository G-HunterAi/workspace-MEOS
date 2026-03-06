/**
 * GET  /api/hunter/decisions?limit=20   → recent decisions
 * POST /api/hunter/decisions            → log decision
 *
 * FIX #11 — limit param is now capped at 200 to prevent runaway queries.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client
import { randomUUID } from "crypto";

export async function GET(req: NextRequest) {
  // FIX #11: cap limit to prevent client-triggered runaway queries
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 20, 200);

  const { data, error } = await supabase
    .from("agent_decisions")
    .select("*")
    .order("decided_at", { ascending: false })
    .limit(limit);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const required = ["situation", "decision"];
  for (const f of required) {
    if (!body[f]) {
      return NextResponse.json({ error: `Missing required field: ${f}` }, { status: 400 });
    }
  }

  // FIX #19 (Rev 8) — Validate confidence before insert. The schema has
  // CHECK (confidence >= 0 AND confidence <= 1). A value like 1.5 or -0.1
  // would cause a CheckViolation from Postgres, propagating as a 500.
  const rawConfidence = body.confidence ?? 0.7;
  const confidence = Number(rawConfidence);
  if (isNaN(confidence) || confidence < 0 || confidence > 1) {
    return NextResponse.json(
      { error: "confidence must be a number between 0 and 1" },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("agent_decisions")
    .insert({
      id: randomUUID(),
      session_id: body.session_id ?? null,
      situation: body.situation,
      decision: body.decision,
      reasoning: body.reasoning ?? null,
      confidence,  // FIX #19: validated above
      reversible: body.reversible ?? true,
      framework_used: body.framework_used ?? null,
      escalated_to_g: body.escalated_to_g ?? false,
      decided_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
