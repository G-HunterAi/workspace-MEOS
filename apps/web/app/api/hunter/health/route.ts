/**
 * GET /api/hunter/health
 * Fast, non-mutating health check for the Hunter Postgres layer.
 *
 * FIX E3 — Added health endpoint. Returns 200 when Supabase is reachable
 *           and all 8 expected tables exist; 503 otherwise.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

// FIX #3 (Rev 4) — Added agent_cache. It was missing despite being a first-class
// table added in v3 that the insights route depends on for its 1-hour cache.
// A missing agent_cache causes insights to burn API quota on every cold start,
// but the health check was returning healthy: true regardless.
const EXPECTED_TABLES = [
  "agent_sessions",
  "agent_elements",
  "agent_decisions",
  "agent_errors",
  "agent_patterns",
  "agent_tasks",
  "agent_learnings",
  "agent_memories",
  "agent_cache",
] as const;

export async function GET() {
  const checks: Record<string, boolean | string> = {};
  let healthy = true;

  // FIX G (Rev 5) — agent_cache has no `id` column (its PK is `key`).
  // Previously all tables were probed with select("id").limit(1), which
  // returned an error for agent_cache and reported it as unhealthy even
  // when the table existed and was working correctly.
  // Now tables with non-id PKs get a table-specific column probe.
  const TABLE_PROBE: Record<string, string> = {
    agent_cache: "key",  // PK is `key TEXT PRIMARY KEY`, not `id`
  };

  try {
    // Check each table with a cheap limit(1) probe on the correct column
    const results = await Promise.allSettled(
      EXPECTED_TABLES.map((t) => {
        const col = TABLE_PROBE[t] ?? "id";
        return getHunterDb().from(t).select(col).limit(1).then(({ error }: { error: { message: string } | null }) => ({
          table: t,
          ok: !error,
          error: error?.message,
        }));
      })
    );

    for (const r of results) {
      if (r.status === "fulfilled") {
        checks[r.value.table] = r.value.ok ? true : r.value.error ?? false;
        if (!r.value.ok) healthy = false;
      } else {
        healthy = false;
      }
    }
  } catch (err) {
    healthy = false;
    checks.supabase = String(err);
  }

  return NextResponse.json(
    { healthy, tables: checks, checked_at: new Date().toISOString() },
    { status: healthy ? 200 : 503 }
  );
}
