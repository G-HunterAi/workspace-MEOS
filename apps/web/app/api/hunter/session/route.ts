/**
 * POST /api/hunter/session → create session
 *
 * FIX #17 — GET removed from this file. It was documented as handling
 *            GET /api/hunter/session/current but this file lives at
 *            /api/hunter/session, so GET here responds to the wrong URL.
 *            GET is now in session/current/route.ts.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client
import { randomUUID } from "crypto";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const id = randomUUID();

  const { data, error } = await supabase
    .from("agent_sessions")
    .insert({
      id,
      channel: body.channel ?? "main",
      summary: body.summary ?? null,
      started_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
