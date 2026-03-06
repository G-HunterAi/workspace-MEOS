/**
 * GET /api/hunter/elements?days=30     → element history for charts
 *
 * FIX #11 — days param is now capped at 365 to prevent runaway queries.
 * FIX #2 (Rev 6) — Added .limit() to prevent Supabase's 1,000-row default
 *                   from silently truncating history chart data. At 8 elements
 *                   × 1 session/day × 365 days = 2,920 rows, the old code was
 *                   already at risk of truncation. 10,000 rows covers ~3.4 years
 *                   of daily use and leaves well clear of the default cap.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client

const HISTORY_ROW_LIMIT = 10_000; // 8 elements × 1250 sessions ≈ 3.4 years of daily use

export async function GET(req: NextRequest) {
  // FIX #11: cap days to prevent client-triggered runaway queries
  // Using `|| 30` instead of `?? "30"` — Number("abc") = NaN, NaN ?? "30"
  // evaluates to NaN (not null/undefined), so the NaN propagates into the
  // Date arithmetic and causes "Invalid time value". `|| 30` treats NaN as falsy.
  const days = Math.min(Number(req.nextUrl.searchParams.get("days")) || 30, 365);
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from("agent_elements")
    .select("element, score, computed_at, session_id")
    .gte("computed_at", cutoff)
    .order("computed_at", { ascending: true })
    .limit(HISTORY_ROW_LIMIT); // FIX #2: was missing — Supabase 1k default silently truncated charts

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}
