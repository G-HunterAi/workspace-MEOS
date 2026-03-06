"use client";

import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
// FIX #10 — Removed unused `isSameWeek` import (was imported but never called).
import { format, startOfWeek } from "date-fns";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type Pattern = {
  id: string;
  description: string;
  prevention_rule: string;
  pattern_type: string;
  occurrences: number;
  auto_inject: boolean;
  active: boolean;
  last_seen: string;
  first_seen: string;
};

type Learning = {
  id: string;
  session_id?: string;
  learned_at: string;
  category?: string;
  what_worked?: string;
  what_surprised?: string;
  what_differently?: string;
  tags?: string[];
};

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------
export default function HunterPatterns() {
  const [tab, setTab] = useState<"patterns" | "learnings">("patterns");

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-mono text-zinc-50">Patterns & Learnings</h1>
        <p className="text-sm text-zinc-500 mt-1">Error patterns + session retrospectives</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800 w-fit">
        {(["patterns", "learnings"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-md text-xs font-mono capitalize transition-colors ${
              tab === t
                ? "bg-amber-500 text-black font-bold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "patterns" ? <PatternsTab /> : <LearningsTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Patterns Tab
// ---------------------------------------------------------------------------
function PatternsTab() {
  const qc = useQueryClient();

  const { data: patterns = [], isLoading, isError } = useQuery<Pattern[]>({
    queryKey: ["hunter-patterns"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/patterns");
      if (!r.ok) throw new Error(`Patterns API error ${r.status}`);
      return r.json();
    },
    staleTime: 30_000,
  });

  // FIX #18 (Rev 8) — Show an error state instead of silently rendering "No patterns yet"
  // when the fetch fails. The previous code only checked isLoading; a network error or
  // Supabase 500 would default to [] and show an empty list with no indication of failure.
  if (isError) {
    return (
      <p className="text-sm text-red-400 font-mono bg-red-500/10 border border-red-500/20 rounded px-4 py-3">
        ✗ Failed to load patterns — check your connection or Supabase status
      </p>
    );
  }

  // FIX C (Rev 5) — mutationFn now checks res.ok. Previously .then(r => r.json())
  // succeeded even on 4xx/5xx, so toggling a pattern appeared to succeed in the UI
  // even when the PATCH was rejected (e.g. invalid field type, auth failure).
  const togglePattern = useMutation({
    mutationFn: async ({
      id, field, value,
    }: { id: string; field: string; value: boolean }) => {
      const res = await fetch(`/api/hunter/patterns/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Failed to update pattern (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hunter-patterns"] }),
    onError: (err) => console.error("Pattern toggle failed:", err.message),
  });

  if (isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-20 rounded-lg bg-zinc-900 border border-zinc-800 animate-pulse" />
        ))}
      </div>
    );
  }

  const active   = patterns.filter((p) => p.active);
  const inactive = patterns.filter((p) => !p.active);

  return (
    <div className="space-y-6">
      {active.length > 0 && (
        <section>
          <h2 className="text-xs font-mono text-amber-400 uppercase tracking-widest mb-3">
            Active ({active.length})
          </h2>
          <div className="space-y-3">
            {active.map((p) => (
              <PatternCard
                key={p.id}
                pattern={p}
                onToggle={(field, value) =>
                  togglePattern.mutate({ id: p.id, field, value })
                }
              />
            ))}
          </div>
        </section>
      )}

      {inactive.length > 0 && (
        <section>
          <h2 className="text-xs font-mono text-zinc-600 uppercase tracking-widest mb-3">
            Disabled ({inactive.length})
          </h2>
          <div className="space-y-2 opacity-50">
            {inactive.map((p) => (
              <PatternCard
                key={p.id}
                pattern={p}
                onToggle={(field, value) =>
                  togglePattern.mutate({ id: p.id, field, value })
                }
              />
            ))}
          </div>
        </section>
      )}

      {patterns.length === 0 && (
        <div className="text-center py-16 text-zinc-600 font-mono">No patterns yet</div>
      )}
    </div>
  );
}

function PatternCard({
  pattern: p,
  onToggle,
}: {
  pattern: Pattern;
  onToggle: (field: string, value: boolean) => void;
}) {
  // FIX #3 (Rev 8) — Add optimistic local state for auto_inject and a toggling
  // guard. The original code bound <Switch> directly to p.auto_inject (server
  // state). On toggle, the PATCH fired but the switch snapped back to the old
  // value immediately (server truth), then flickered to the new value after
  // onSuccess refetch (~500ms). Rapid clicks could fire multiple mutations.
  //
  // Fix: local `autoInject` state mirrors server truth. useEffect syncs it when
  // polling delivers fresh data. Optimistic update flips before the PATCH fires.
  // `toggling` disables both the Switch and Enable/Disable button while in flight;
  // it clears when the parent query refetches and the useEffect runs.
  const [autoInject, setAutoInject] = useState(p.auto_inject);
  const [toggling, setToggling] = useState(false);

  useEffect(() => {
    setAutoInject(p.auto_inject);
    setToggling(false); // reset guard once server data arrives
  }, [p.auto_inject, p.active]);

  const handleAutoInjectToggle = (next: boolean) => {
    setAutoInject(next);
    setToggling(true);
    onToggle("auto_inject", next);
  };

  const handleActiveToggle = () => {
    setToggling(true);
    onToggle("active", !p.active);
  };

  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardContent className="p-4">
        <div className="flex items-start gap-4">
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-[10px] border-zinc-700 text-zinc-500 font-mono">
                {p.pattern_type}
              </Badge>
              <span className="text-[10px] font-mono text-zinc-600">{p.occurrences}× seen</span>
              <span className="text-[10px] text-zinc-700">
                last {format(new Date(p.last_seen), "MMM d")}
              </span>
            </div>
            <p className="text-sm text-zinc-300">{p.description}</p>
            <div className="bg-amber-500/5 border border-amber-500/15 rounded px-2.5 py-1.5">
              <p className="text-xs text-amber-400/80">→ {p.prevention_rule}</p>
            </div>
          </div>

          <div className="flex flex-col items-end gap-3 shrink-0">
            <div className="flex flex-col items-end gap-1.5">
              <span className="text-[10px] font-mono text-zinc-600">Auto-inject</span>
              <Switch
                checked={autoInject}
                onCheckedChange={handleAutoInjectToggle}
                disabled={toggling}
                className="data-[state=checked]:bg-amber-500 scale-75"
              />
            </div>
            <button
              onClick={handleActiveToggle}
              disabled={toggling}
              className={`text-[10px] font-mono border rounded px-2 py-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                p.active
                  ? "border-red-500/30 text-red-400/60 hover:text-red-400 hover:border-red-500/60"
                  : "border-emerald-500/30 text-emerald-400/60 hover:text-emerald-400"
              }`}
            >
              {toggling ? "..." : p.active ? "Disable" : "Enable"}
            </button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Learnings Tab
// ---------------------------------------------------------------------------
function LearningsTab() {
  const { data: learnings = [], isLoading, isError } = useQuery<Learning[]>({
    queryKey: ["hunter-learnings"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/learnings");
      if (!r.ok) throw new Error(`Learnings API error ${r.status}`);
      return r.json();
    },
    staleTime: 60_000,
  });

  if (isError) {
    return (
      <p className="text-sm text-red-400 font-mono bg-red-500/10 border border-red-500/20 rounded px-4 py-3">
        ✗ Failed to load learnings — check your connection or Supabase status
      </p>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-32 rounded-lg bg-zinc-900 border border-zinc-800 animate-pulse" />
        ))}
      </div>
    );
  }

  // FIX #4 — Group by week using a sortable ISO key (yyyy-MM-dd) instead of
  // "MMM d, yyyy". The original key ("Jan 26, 2026") sorted alphabetically, so
  // December ("Dec") sorted before January ("Jan") across year boundaries.
  const byWeek: Record<string, { label: string; items: Learning[] }> = {};
  for (const l of learnings) {
    const weekDate = startOfWeek(new Date(l.learned_at));
    const sortKey  = format(weekDate, "yyyy-MM-dd");    // sortable, never shown to user
    const label    = format(weekDate, "MMM d, yyyy");   // display label
    if (!byWeek[sortKey]) byWeek[sortKey] = { label, items: [] };
    byWeek[sortKey].items.push(l);
  }

  // Sort descending (newest week first) — yyyy-MM-dd sorts lexicographically
  const weeks = Object.entries(byWeek).sort(([a], [b]) => b.localeCompare(a));

  if (weeks.length === 0) {
    return (
      <div className="text-center py-16 text-zinc-600 font-mono">No learnings yet</div>
    );
  }

  return (
    <div className="space-y-8">
      {/* FIX #13 (Rev 4) — Use sortKey (yyyy-MM-dd) as the React key, not
          label (MMM d, yyyy). The label is a display string that could be
          localised or reformatted; the sort key is a stable ISO date string
          that uniquely identifies each week and will never collide. */}
      {weeks.map(([sortKey, { label, items }]) => (
        <section key={sortKey}>
          <h2 className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-3">
            Week of {label}
          </h2>
          <div className="space-y-3">
            {items.map((l) => (
              <LearningCard key={l.id} learning={l} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function LearningCard({ learning: l }: { learning: Learning }) {
  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          {l.category && (
            <Badge variant="outline" className="text-[10px] border-zinc-700 text-zinc-500">
              {l.category}
            </Badge>
          )}
          <span className="text-[10px] text-zinc-600 font-mono">
            {format(new Date(l.learned_at), "MMM d · HH:mm")}
          </span>
          {l.tags && l.tags.map((tag) => (
            <span key={tag} className="text-[10px] text-amber-500/50 font-mono">#{tag}</span>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {l.what_worked && (
            <div className="bg-emerald-500/5 border border-emerald-500/15 rounded p-3">
              <div className="text-[10px] text-emerald-400/70 uppercase tracking-wider font-mono mb-1.5">
                What worked
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{l.what_worked}</p>
            </div>
          )}
          {l.what_surprised && (
            <div className="bg-amber-500/5 border border-amber-500/15 rounded p-3">
              <div className="text-[10px] text-amber-400/70 uppercase tracking-wider font-mono mb-1.5">
                Surprised by
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{l.what_surprised}</p>
            </div>
          )}
          {l.what_differently && (
            <div className="bg-blue-500/5 border border-blue-500/15 rounded p-3">
              <div className="text-[10px] text-blue-400/70 uppercase tracking-wider font-mono mb-1.5">
                Do differently
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{l.what_differently}</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
