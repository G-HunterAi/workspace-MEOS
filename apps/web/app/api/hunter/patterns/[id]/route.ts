/**
 * PATCH /api/hunter/patterns/[id]
 * Body: { active?: boolean, auto_inject?: boolean }
 *
 * FIX #7 — Boolean fields are now type-validated before hitting the DB.
 *           Previously a string like active: "true" would be sent to a BOOLEAN
 *           column, causing Supabase to return a 500 with an opaque error message.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json().catch(() => ({}));
  const updates: Record<string, unknown> = {};

  // FIX #7 — Validate each boolean field before accepting it.
  if ("active" in body) {
    if (typeof body.active !== "boolean") {
      return NextResponse.json(
        { error: "active must be a boolean (true or false)" },
        { status: 400 }
      );
    }
    updates.active = body.active;
  }

  if ("auto_inject" in body) {
    if (typeof body.auto_inject !== "boolean") {
      return NextResponse.json(
        { error: "auto_inject must be a boolean (true or false)" },
        { status: 400 }
      );
    }
    updates.auto_inject = body.auto_inject;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "No valid fields to update. Accepted: active, auto_inject" },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("agent_patterns")
    .update(updates)
    .eq("id", params.id)
    .select()
    .single();

  if (error) {
    // PGRST116 = no rows matched WHERE id = params.id (pattern not found)
    if (error.code === "PGRST116") {
      return NextResponse.json({ error: `Pattern ${params.id} not found` }, { status: 404 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json(data);
}
