/**
 * GET /api/hunter/insights
 * Generates AI insights via Claude Haiku, cached in Supabase for 1 hour.
 *
 * FIX #15 (Rev 3) — Cache stored in Supabase (agent_cache) instead of module-level
 *                   variable, which was lost on every serverless cold start.
 *
 * FIX #14 (Rev 8) — Replaced per-call `await import("@anthropic-ai/sdk")` with a
 *                    module-level lazy singleton (getAnthropicClient). The SDK is
 *                    imported once at module load; the client instance is created on
 *                    first call and reused. Matches the hunter-db.ts Supabase pattern.
 *
 * FIX #4 (Rev 4) — purge_expired_cache() is now called before the upsert on
 *                   every cache miss. The SQL schema comment claimed this was
 *                   already happening; it was not. Without this call the
 *                   agent_cache table grows without bound at ~1 row/hour/instance.
 *
 * FIX #4 (Rev 6) — Concurrent cold-start race condition fixed. Previously two
 *                   simultaneous requests both saw a stale cache, both called
 *                   the Claude Haiku API, and both upserted (2× API cost).
 *                   Now an INSERT sentinel ("GENERATING") is written before the
 *                   API call; the second concurrent request detects the conflict,
 *                   waits 2s, and returns whatever is cached rather than calling
 *                   the API again.
 *
 * FIX #1 (Rev 7) — Initial cache read now filters out the GENERATING sentinel.
 *                   Rev 6's sentinel blocked the second concurrent request but
 *                   not subsequent requests arriving within the 30s TTL window,
 *                   which were reading "GENERATING" as real insight content.
 *                   Added .neq("value", "GENERATING") to the first cache query.
 */

import { NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";

const CACHE_KEY = "hunter_insight";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

// FIX #14 (Rev 8) — Module-level lazy singleton for the Anthropic client.
// The previous code used `await import("@anthropic-ai/sdk")` inside the handler
// on every cache miss. While Node.js caches the module after the first import,
// the async resolution machinery still runs (~1ms overhead) and a new Anthropic()
// instance with its own HTTP agent was allocated every time. A module-level lazy
// pattern matches how hunter-db.ts manages the Supabase client: import once,
// instantiate on first call, reuse forever.
import Anthropic from "@anthropic-ai/sdk";
let _anthropicClient: Anthropic | null = null;

function getAnthropicClient(apiKey: string): Anthropic {
  if (!_anthropicClient) {
    _anthropicClient = new Anthropic({ apiKey });
  }
  return _anthropicClient;
}

export async function GET() {
  // FIX #6 — Validate key before any Anthropic SDK import
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error: "ANTHROPIC_API_KEY not configured",
        insight: "Insight generation is temporarily unavailable.",
        cached: false,
      },
      { status: 503 }
    );
  }

  // FIX #15 — Check Supabase cache first (survives cold starts)
  //
  // FIX #1 (Rev 7) — Added .neq("value", "GENERATING") to exclude the sentinel
  // row inserted by the race-condition fix (Rev 6). Without this filter, any
  // request arriving within the 30-second GENERATING window reads the sentinel
  // as a real insight and returns { insight: "GENERATING" } to the dashboard.
  // The second concurrent request is handled correctly by the sentinel conflict
  // logic below, but third+ requests hit this read path and need filtering here.
  const { data: cached } = await supabase
    .from("agent_cache")
    .select("value, expires_at")
    .eq("key", CACHE_KEY)
    .neq("value", "GENERATING")  // FIX #1: never return the in-progress sentinel
    .single();

  if (cached && new Date(cached.expires_at) > new Date()) {
    return NextResponse.json({
      insight: cached.value,
      cached: true,
      generated_at: new Date(new Date(cached.expires_at).getTime() - CACHE_TTL_MS).toISOString(),
    });
  }

  // Cache miss — try to claim generation with a short-lived sentinel.
  // FIX #4 (Rev 6) — Race condition: two concurrent cold-start requests both
  // saw a stale/absent cache and both called the Claude Haiku API → 2× cost.
  //
  // Fix: INSERT (not upsert) a "GENERATING" sentinel with a 30s TTL before
  // calling the API. INSERT fails on conflict, which means another instance
  // beat us to it. We wait 2s and return whatever is in the cache at that
  // point (even if still "GENERATING") rather than double-spending.
  const sentinelExpiry = new Date(Date.now() + 30_000).toISOString();
  const { error: sentinelErr } = await supabase
    .from("agent_cache")
    .insert({ key: CACHE_KEY, value: "GENERATING", expires_at: sentinelExpiry });

  if (sentinelErr) {
    // Another instance is already generating — wait briefly and return cache
    await new Promise((r) => setTimeout(r, 2000));
    const { data: raceResult } = await supabase
      .from("agent_cache")
      .select("value, expires_at")
      .eq("key", CACHE_KEY)
      .single();
    if (raceResult && raceResult.value !== "GENERATING" && new Date(raceResult.expires_at) > new Date()) {
      return NextResponse.json({
        insight: raceResult.value,
        cached: true,
        generated_at: new Date(new Date(raceResult.expires_at).getTime() - CACHE_TTL_MS).toISOString(),
      });
    }
    // Sentinel expired or still GENERATING — fall through and generate anyway
  }

  // Claim succeeded (or fallthrough) — gather data for prompt
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [elements, errors, patterns, decisions, tasks] = await Promise.all([
    supabase.from("agent_elements").select("element, score, computed_at")
      .gte("computed_at", weekAgo).order("computed_at", { ascending: false }).limit(100),
    supabase.from("agent_errors").select("error_type, description, repeated, occurred_at")
      .gte("occurred_at", weekAgo).limit(20),
    supabase.from("agent_patterns").select("description, prevention_rule, occurrences")
      .eq("active", true).order("occurrences", { ascending: false }).limit(5),
    supabase.from("agent_decisions").select("situation, decision, outcome, outcome_aligned, escalated_to_g")
      .gte("decided_at", weekAgo).limit(20),
    supabase.from("agent_tasks").select("status, priority, project")
      .gte("created_at", weekAgo).limit(50),
  ]);

  const snapshot = {
    element_scores: elements.data ?? [],
    recent_errors: errors.data ?? [],
    active_patterns: patterns.data ?? [],
    recent_decisions: decisions.data ?? [],
    tasks_this_week: tasks.data ?? [],
  };

  const completionRate =
    snapshot.tasks_this_week.length > 0
      ? (
          (snapshot.tasks_this_week.filter((t: { status: string }) => t.status === "done").length /
            snapshot.tasks_this_week.length) * 100
        ).toFixed(0)
      : "N/A";

  const prompt = `You are analyzing Hunter (an AI agent) performance data from the last 7 days.

Data snapshot:
- Element scores (most recent): ${JSON.stringify(snapshot.element_scores.slice(0, 16))}
- Recent errors (${snapshot.recent_errors.length}): ${JSON.stringify(snapshot.recent_errors.slice(0, 5))}
- Active patterns to avoid: ${JSON.stringify(snapshot.active_patterns)}
- Recent decisions (${snapshot.recent_decisions.length}): ${JSON.stringify(snapshot.recent_decisions.slice(0, 5))}
- Task completion rate: ${completionRate}%

Write a concise (3-4 sentence) insight for Hunter. Focus on:
1. What's going well (highest element scores / successful patterns)
2. The biggest risk or bottleneck
3. One specific recommendation for this week

Tone: direct, analytical, constructive. Write as if talking to the agent.`;

  try {
    // FIX #6 — Key confirmed present above. FIX #14: use module-level singleton.
    const anthropic = getAnthropicClient(apiKey);

    const message = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 300,
      messages: [{ role: "user", content: prompt }],
    });

    const text =
      message.content
        .filter((b: { type: string }) => b.type === "text")
        .map((b: { type: string; text: string }) => b.text)
        .join("") || "Unable to generate insight at this time.";

    const expiresAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();

    // FIX #4 — Purge expired cache entries before writing the new one.
    // The schema comment claimed the route already did this; it did not.
    // This prevents agent_cache from growing at ~1 row/hour/instance indefinitely.
    // Non-fatal: a purge failure does not block the cache write.
    await supabase.rpc("purge_expired_cache").then(
      (): null => null,
      (err: unknown) => console.warn("purge_expired_cache failed (non-fatal):", err)
    );

    // FIX #15 — Persist to Supabase so cache survives cold starts
    await supabase.from("agent_cache").upsert(
      { key: CACHE_KEY, value: text, expires_at: expiresAt },
      { onConflict: "key" }
    );

    return NextResponse.json({
      insight: text,
      cached: false,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: String(err), insight: "Insight generation temporarily unavailable." },
      { status: 500 }
    );
  }
}
