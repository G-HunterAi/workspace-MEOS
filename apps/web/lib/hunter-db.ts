/**
 * lib/hunter-db.ts — Shared Supabase client for all Hunter API routes.
 * Uses service role key for server-side operations (bypasses RLS).
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";

let _client: SupabaseClient | null = null;

export function getHunterDb(): SupabaseClient {
  if (_client) return _client;

  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for Hunter routes"
    );
  }

  _client = createClient(url, key, {
    auth: { persistSession: false },
  });

  return _client;
}

// Named export for backwards compat with routes that import `supabase`
export const supabase = {
  from: (table: string) => getHunterDb().from(table),
};
