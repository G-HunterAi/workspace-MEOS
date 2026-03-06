/**
 * GET /api/hunter/patterns  → active auto-inject patterns
 *
 * FIX #10 (Rev 4) — Added .limit(50). Previously the query returned all active
 *                    patterns with no cap. Patterns are injection candidates for
 *                    context windows; 50 is more than enough and prevents the
 *                    Supabase 1,000-row default from silently applying.
 *
 * FIX #11 (Rev 4) — Import ordering corrected: JSDoc first, then imports.
 *                    The supabase import was previously the very first line of
 *                    the file, before the JSDoc block.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

export async function GET() {
  const { data, error } = await supabase
    .from("agent_patterns")
    .select("*")
    .eq("active", true)
    .order("occurrences", { ascending: false })
    .limit(50); // FIX #10: was missing — unbounded query

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}
