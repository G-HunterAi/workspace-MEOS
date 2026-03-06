/**
 * GET /api/hunter/dashboard
 * Returns everything the dashboard needs in one call.
 * No auth required (internal tool).
 *
 * FIX #3 — Removed unused Anthropic import/instantiation that was here by mistake.
 *           Insights are generated in /api/hunter/insights, not here.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client

export async function GET() {
  try {
    const [
      sessionRes,
      elementsRes,
      tasksRes,
      patternsRes,
      decisionsRes,
      weeklyStatsRes,
    ] = await Promise.allSettled([
      getCurrentSession(),
      getLatestElements(),
      getPendingTasks(),
      getActivePatterns(),
      getRecentDecisions(10),
      getWeeklyStats(),
    ]);

    return NextResponse.json({
      current_session: settled(sessionRes),
      latest_elements: settled(elementsRes),
      pending_tasks: settled(tasksRes),
      active_patterns: settled(patternsRes),
      recent_decisions: settled(decisionsRes),
      weekly_stats: settled(weeklyStatsRes),
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

function settled<T>(result: PromiseSettledResult<T>): T | null {
  return result.status === "fulfilled" ? result.value : null;
}

// ---------------------------------------------------------------------------
async function getCurrentSession() {
  const { data } = await supabase
    .from("agent_sessions")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(1)
    .single();
  return data;
}

async function getLatestElements() {
  // FIX #8 — Use DISTINCT ON via RPC instead of a fragile limit(64).
  // With a hard limit, elements would go missing after ~8 sessions.
  // The Postgres function uses DISTINCT ON (element) ORDER BY computed_at DESC.
  const { data, error } = await supabase.rpc("get_latest_elements");
  if (error) {
    // Graceful fallback: fetch a generous window and deduplicate in JS
    // FIX E (Rev 5): was .limit(800) = 100 sessions × 8 elements — breaks after ~100 sessions
    // (roughly 3 months of daily use). Increased to 8000 = 1000 sessions × 8, which
    // covers ~3 years of daily use before the fallback window starts dropping data.
    const { data: rows } = await supabase
      .from("agent_elements")
      .select("element, score, computed_at, session_id")
      .order("computed_at", { ascending: false })
      .limit(8000);

    if (!rows) return [];
    const seen = new Set<string>();
    return rows.filter((r: { element: string }) => {
      if (seen.has(r.element)) return false;
      seen.add(r.element);
      return true;
    });
  }
  return data ?? [];
}

async function getPendingTasks() {
  const { data } = await supabase
    .from("agent_tasks")
    .select("id, title, status, priority, project, due_at, created_at")
    .in("status", ["pending", "in_progress"])
    .order("priority", { ascending: true })
    .limit(10);
  return data ?? [];
}

async function getActivePatterns() {
  const { data } = await supabase
    .from("agent_patterns")
    .select("id, description, prevention_rule, pattern_type, occurrences, last_seen, auto_inject")
    .eq("active", true)
    .eq("auto_inject", true)
    .order("occurrences", { ascending: false })
    .limit(10);
  return data ?? [];
}

async function getRecentDecisions(limit: number) {
  const { data } = await supabase
    .from("agent_decisions")
    .select("id, situation, decision, confidence, reversible, escalated_to_g, outcome, decided_at")
    .order("decided_at", { ascending: false })
    .limit(limit);
  return data ?? [];
}

// FIX #7 (Rev 4) — getWeeklyStats() now uses Supabase's `count: "exact"` option
// instead of fetching all matching rows and counting in JS. The previous
// approach had two problems:
//   1. No .limit() → Supabase's 1,000-row default silently capped results,
//      understating counts on busy deployments.
//   2. Fetching full rows for counting was wasteful; only the count mattered.
// Each stat that previously required a client-side `.filter()` now gets its
// own targeted query with server-side filtering, returning count only.
async function getWeeklyStats() {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    sessions,
    tasksAll,
    tasksDone,
    errors,
    errorsRepeated,
    decisions,
    decisionsEscalated,
  ] = await Promise.all([
    supabase
      .from("agent_sessions")
      .select("id", { count: "exact", head: true })
      .gte("started_at", weekAgo),
    supabase
      .from("agent_tasks")
      .select("id", { count: "exact", head: true })
      .gte("created_at", weekAgo),
    supabase
      .from("agent_tasks")
      .select("id", { count: "exact", head: true })
      .eq("status", "done")
      .gte("created_at", weekAgo),
    supabase
      .from("agent_errors")
      .select("id", { count: "exact", head: true })
      .gte("occurred_at", weekAgo),
    supabase
      .from("agent_errors")
      .select("id", { count: "exact", head: true })
      .eq("repeated", true)
      .gte("occurred_at", weekAgo),
    supabase
      .from("agent_decisions")
      .select("id", { count: "exact", head: true })
      .gte("decided_at", weekAgo),
    supabase
      .from("agent_decisions")
      .select("id", { count: "exact", head: true })
      .eq("escalated_to_g", true)
      .gte("decided_at", weekAgo),
  ]);

  return {
    sessions:              sessions.count ?? 0,
    tasks_total:           tasksAll.count ?? 0,
    tasks_completed:       tasksDone.count ?? 0,
    errors_total:          errors.count ?? 0,
    errors_repeated:       errorsRepeated.count ?? 0,
    decisions_autonomous:  (decisions.count ?? 0) - (decisionsEscalated.count ?? 0),
    decisions_escalated:   decisionsEscalated.count ?? 0,
  };
}
