/**
 * POST /api/hunter/memories/search
 * Body: { query: string, limit?: number, min_importance?: number }
 *
 * Uses Supabase RPC for pgvector cosine similarity search.
 * Requires DB function: search_agent_memories(query_embedding, match_threshold, match_count)
 *
 * FIX #4 — TaskType is now imported from the SDK enum instead of cast via
 *           `as unknown as string`, which defeated TypeScript's type system.
 *
 * FIX #3 (Rev 6) — GoogleGenerativeAI is now initialised lazily inside
 *                   getQueryEmbedding() instead of at module load time with a
 *                   non-null assertion `process.env.GEMINI_API_KEY!`.
 *
 * FIX #9 (Rev 8) — ILIKE keyword fallback now fires a fire-and-forget
 *                   access_count increment, matching the behaviour of the
 *                   pgvector semantic path. Previously ILIKE results never
 *                   incremented access_count, so all keyword-retrieved memories
 *                   appeared permanently unused (access_count = 0) in telemetry.
 */

import { NextRequest, NextResponse } from "next/server";
import { getHunterDb } from "@/lib/hunter-db";  // FIX E1: shared client
import { GoogleGenerativeAI, TaskType } from "@google/generative-ai";  // FIX #4

// FIX #3 (Rev 6) — removed module-level:
//   const genai = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!)
// Client is now created lazily inside getQueryEmbedding() after key validation.

async function getQueryEmbedding(text: string): Promise<number[] | null> {
  // FIX #3 (Rev 6) — explicit key check; no ! assertion
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("GEMINI_API_KEY not set — memories/search falling back to keyword search");
    return null;
  }
  try {
    const genai = new GoogleGenerativeAI(apiKey);
    const model = genai.getGenerativeModel({ model: "text-embedding-004" });
    const result = await model.embedContent({
      content: { parts: [{ text }], role: "user" },
      taskType: TaskType.RETRIEVAL_QUERY,  // FIX #4: proper enum, not `as unknown as string`
    });
    return result.embedding.values;
  } catch (err) {
    console.error("Embedding failed:", err);
    return null;
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  // FIX A (Rev 5) — NaN-safe limit coercion.
  // body.limit ?? 8 evaluates to body.limit when it is any truthy non-null value,
  // including a non-numeric string like "abc". Number("abc") = NaN, and
  // Math.min(NaN, 50) = NaN, so supabase.rpc(...).limit(NaN) returns all rows.
  // Using `|| 8` instead of `?? 8` treats NaN as falsy, clamping it to 8.
  const { query } = body;
  const limit = Math.min(Number(body.limit) || 8, 50);

  // FIX (Rev 9) — Clamp min_importance to [0, 1]. A non-numeric string passed
  // as min_importance produces NaN, which silently removes the importance filter
  // from both the pgvector and ILIKE queries, returning all memories regardless
  // of quality. Default 0.4 is applied when value is missing, NaN, or out of range.
  const rawImportance = Number(body.min_importance);
  const min_importance =
    isNaN(rawImportance) || rawImportance < 0 || rawImportance > 1 ? 0.4 : rawImportance;

  if (!query?.trim()) {
    return NextResponse.json({ error: "query is required" }, { status: 400 });
  }

  const embedding = await getQueryEmbedding(query);

  let data;
  let error;

  if (embedding) {
    ({ data, error } = await supabase.rpc("search_agent_memories", {
      query_embedding: embedding,
      match_threshold: min_importance,
      match_count: limit,
    }));
  } else {
    // Keyword fallback — no embedding available
    ({ data, error } = await supabase
      .from("agent_memories")
      .select("id, source, content, importance, tags, created_at")
      .gte("importance", min_importance)
      .ilike("content", `%${query}%`)
      .order("importance", { ascending: false })
      .limit(limit));

    // FIX #9 (Rev 8) — Fire-and-forget access_count update for ILIKE results.
    // The pgvector path (db_postgres.py search_memories) already tracks access via
    // a daemon thread. The ILIKE fallback was missing this step, leaving all
    // keyword-retrieved memories with a permanent access_count of 0. We replicate
    // the same telemetry here using a direct UPDATE (access_count = access_count + 1
    // is expressed via rpc("increment") — or here via a raw UPDATE for simplicity).
    // Non-fatal: a failure is logged but never surfaced.
    //
    // NOTE: Supabase JS client doesn't support `col + 1` arithmetic in .update().
    // We use .rpc("increment_memory_access") backed by the SQL function in the schema.
    // If the function is missing, the error is caught and logged; it never surfaces.
    if (data && data.length > 0) {
      const ids = (data as { id: string }[]).map((r) => r.id);
      supabase.rpc("increment_memory_access", { memory_ids: ids }).then(
        (): null => null,
        (err: unknown) => console.warn("ILIKE access_count update failed (non-fatal):", err)
      );
    }
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}
