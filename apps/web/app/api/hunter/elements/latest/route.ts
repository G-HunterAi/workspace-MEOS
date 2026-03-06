/**
 * GET /api/hunter/elements/latest
 * Returns the most recent score for each of the 8 elements.
 *
 * FIX #8 — Original used .limit(80) (8 elements × 10 sessions), which silently
 *           dropped elements after the 10th session. Now uses a Postgres
 *           DISTINCT ON query via RPC for correctness at any session count.
 *           Falls back to a generous JS dedup if the RPC doesn't exist yet.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client

export async function GET() {
  // Primary: use a Postgres DISTINCT ON function (correct at any session count)
  const { data: rpcData, error: rpcError } = await supabase.rpc("get_latest_elements");

  if (!rpcError && rpcData) {
    return NextResponse.json(rpcData);
  }

  // Fallback: fetch a generous window and deduplicate in JS
  // FIX E (Rev 5): was .limit(800) = 100 sessions × 8 — breaks after ~3 months daily use.
  // 8000 = 1000 sessions × 8 covers ~3 years of daily use.
  const { data, error } = await supabase
    .from("agent_elements")
    .select("element, score, computed_at, session_id")
    .order("computed_at", { ascending: false })
    .limit(8000);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json([]);

  const seen = new Set<string>();
  const latest = data.filter((row: { element: string }) => {
    if (seen.has(row.element)) return false;
    seen.add(row.element);
    return true;
  });

  return NextResponse.json(latest);
}

/*
 Add this function to Supabase SQL Editor for correct DISTINCT ON behaviour:

 CREATE OR REPLACE FUNCTION get_latest_elements()
 RETURNS TABLE(element text, score float8, computed_at timestamptz, session_id text)
 LANGUAGE sql STABLE AS $$
   SELECT DISTINCT ON (element) element, score, computed_at, session_id
   FROM agent_elements
   ORDER BY element, computed_at DESC;
 $$;
*/
