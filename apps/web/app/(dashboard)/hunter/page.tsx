"use client";

import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDistanceToNow } from "date-fns";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type DashboardData = {
  current_session: {
    id: string;
    started_at: string;
    channel: string;
    tasks_completed: number;
    tasks_started: number;
    decisions_made: number;
    errors_encountered: number;
    errors_repeated: number;
  } | null;
  latest_elements: {
    element: string;
    score: number;
    computed_at: string;
  }[] | null;
  pending_tasks: { id: string; title: string; priority: number; project?: string }[];
  active_patterns: {
    id: string;
    description: string;
    prevention_rule: string;
    occurrences: number;
    auto_inject: boolean;
  }[];
  recent_decisions: {
    id: string;
    decision: string;
    situation: string;
    reversible: boolean;
    escalated_to_g: boolean;
    outcome?: string;
    decided_at: string;
  }[];
  weekly_stats: {
    sessions: number;
    tasks_completed: number;
    tasks_total: number;
    errors_total: number;
    errors_repeated: number;
    decisions_autonomous: number;
    decisions_escalated: number;
  } | null;
};

type InsightData = { insight: string; generated_at: string };

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const ELEMENTS = [
  "state", "capacity", "authority", "programming",
  "focus", "connection", "purpose", "growth",
] as const;

const ELEMENT_LABELS: Record<string, string> = {
  state: "State",
  capacity: "Capacity",
  authority: "Authority",
  programming: "Programming",
  focus: "Focus",
  connection: "Connection",
  purpose: "Purpose",
  growth: "Growth",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function scoreColor(score: number): string {
  if (score >= 8.5) return "text-emerald-400";
  if (score >= 7.0) return "text-amber-400";
  if (score >= 5.0) return "text-orange-400";
  return "text-red-400";
}

function scoreBg(score: number): string {
  if (score >= 8.5) return "bg-emerald-400/10";
  if (score >= 7.0) return "bg-amber-400/10";
  if (score >= 5.0) return "bg-orange-400/10";
  return "bg-red-400/10";
}

function ScoreBar({ score }: { score: number }) {
  return (
    <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-700 ${
          score >= 8.5
            ? "bg-emerald-400"
            : score >= 7.0
            ? "bg-amber-400"
            : score >= 5.0
            ? "bg-orange-400"
            : "bg-red-500"
        }`}
        style={{ width: `${(score / 10) * 100}%` }}
      />
    </div>
  );
}

// FIX #5 (Rev 6) — PriorityBadge component removed. It was defined here with a
// full PRIORITY_STYLES lookup table but never rendered anywhere in this file.
// The Tasks page (tasks/page.tsx) uses priority badges correctly. This file's
// compact pending-tasks list does not need a badge component.

// ---------------------------------------------------------------------------
// Main Dashboard Page
// ---------------------------------------------------------------------------
export default function HunterDashboard() {
  // FIX #8 (Rev 8) — Both fetch calls now throw on non-ok responses.
  // Previously fetch() resolved on any HTTP status; a { error: "..." } body
  // from a 500 was treated as valid data, rendering the dashboard blank with
  // no error message. React Query sets isError:true when the queryFn throws.
  const { data, isLoading, error } = useQuery<DashboardData>({
    queryKey: ["hunter-dashboard"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/dashboard");
      if (!r.ok) throw new Error(`Dashboard API error ${r.status}`);
      return r.json();
    },
    refetchInterval: 30_000,
    staleTime: 25_000,
  });

  const { data: insightData, isLoading: insightLoading } = useQuery<InsightData>({
    queryKey: ["hunter-insights"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/insights");
      if (!r.ok) throw new Error(`Insights API error ${r.status}`);
      return r.json();
    },
    staleTime: 60 * 60 * 1000, // 1 hour
  });

  const session = data?.current_session;
  const elements = data?.latest_elements ?? [];
  const elementMap = Object.fromEntries(elements.map((e) => [e.element, e]));
  const stats = data?.weekly_stats;

  const sessionAge = session?.started_at
    ? formatDistanceToNow(new Date(session.started_at), { addSuffix: false })
    : null;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b] animate-pulse" />
            <h1 className="text-2xl font-bold tracking-tight text-zinc-50 font-mono">
              HUNTER
            </h1>
            <span className="text-zinc-500 text-sm">Agent Intelligence</span>
          </div>
          {session && (
            <p className="text-xs text-zinc-500 mt-1 ml-5 font-mono">
              Session {session.id.slice(0, 8)} · {session.channel} · {sessionAge} active
            </p>
          )}
        </div>
        <div className="text-right text-xs text-zinc-600 font-mono">
          <div>Auto-refresh 30s</div>
          {data && <div className="text-zinc-700">live</div>}
        </div>
      </div>

      {/* 8-Element Table */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-mono text-amber-400 tracking-widest uppercase">
            Element Scores
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y divide-zinc-800/60">
            {/* Header row */}
            <div className="grid grid-cols-[160px_80px_1fr] gap-4 px-6 py-2 text-[11px] text-zinc-600 uppercase tracking-wider font-mono">
              <span>Element</span>
              <span>Score</span>
              <span>Level</span>
            </div>

            {ELEMENTS.map((el) => {
              const row = elementMap[el];
              const score = row?.score ?? null;
              return (
                <div
                  key={el}
                  className={`grid grid-cols-[160px_80px_1fr] gap-4 px-6 py-3.5 transition-colors hover:bg-zinc-800/30 ${
                    score !== null ? scoreBg(score) : ""  // FIX #17: score===0 is falsy but valid
                  }`}
                >
                  <span className="text-sm text-zinc-300 font-medium capitalize">
                    {ELEMENT_LABELS[el]}
                  </span>
                  {score !== null ? (
                    <>
                      <span className={`text-sm font-mono font-bold ${scoreColor(score)}`}>
                        {score.toFixed(1)}<span className="text-zinc-600 font-normal">/10</span>
                      </span>
                      <div className="flex items-center">
                        <div className="w-40">
                          <ScoreBar score={score} />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="text-zinc-700 text-sm font-mono">—</span>
                      <span className="text-zinc-700 text-xs">no data</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Stats Row */}
      {session && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard
            label="Tasks"
            value={`${session.tasks_completed}/${session.tasks_started}`}
            sub="completed / started"
          />
          <StatCard
            label="Errors"
            value={`${session.errors_encountered}`}
            sub={`${session.errors_repeated} repeated`}
            alert={session.errors_repeated > 0}
          />
          <StatCard
            label="Decisions"
            value={`${session.decisions_made}`}
            sub="this session"
          />
          {stats && (
            <StatCard
              label="Escalated"
              value={`${stats.decisions_escalated}`}
              sub="to G this week"
              alert={stats.decisions_escalated > 3}
            />
          )}
        </div>
      )}

      {/* AI Insight */}
      <Card className="bg-zinc-900 border-amber-500/20 border">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-mono text-amber-400 tracking-widest uppercase">
            AI Insight
          </CardTitle>
        </CardHeader>
        <CardContent>
          {insightLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-4 w-full bg-zinc-800" />
              <Skeleton className="h-4 w-3/4 bg-zinc-800" />
            </div>
          ) : insightData?.insight ? (
            <p className="text-sm text-zinc-300 leading-relaxed">{insightData.insight}</p>
          ) : (
            <p className="text-sm text-zinc-600">No insight available</p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Active Patterns */}
        <PatternList patterns={data?.active_patterns ?? []} loading={isLoading} />

        {/* Recent Decisions */}
        <DecisionList decisions={data?.recent_decisions?.slice(0, 5) ?? []} loading={isLoading} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------
function StatCard({
  label, value, sub, alert = false,
}: {
  label: string; value: string; sub: string; alert?: boolean;
}) {
  return (
    <div className={`rounded-lg border p-4 bg-zinc-900 ${
      alert ? "border-red-500/30" : "border-zinc-800"
    }`}>
      <div className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider mb-1">{label}</div>
      <div className={`text-2xl font-mono font-bold ${alert ? "text-red-400" : "text-zinc-100"}`}>
        {value}
      </div>
      <div className="text-xs text-zinc-600 mt-0.5">{sub}</div>
    </div>
  );
}

function PatternList({
  patterns,
  loading,
}: {
  patterns: DashboardData["active_patterns"];
  loading: boolean;
}) {
  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-xs font-mono text-zinc-400 tracking-widest uppercase">
          Active Patterns ({patterns.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-12 bg-zinc-800" />
          ))
        ) : patterns.length === 0 ? (
          <p className="text-zinc-600 text-sm">No active patterns</p>
        ) : (
          patterns.map((p) => (
            <PatternRow key={p.id} pattern={p} />
          ))
        )}
      </CardContent>
    </Card>
  );
}

function PatternRow({ pattern }: { pattern: DashboardData["active_patterns"][0] }) {
  return (
    <div className="rounded-md bg-zinc-800/40 p-3 border border-zinc-700/40">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-xs text-zinc-300 leading-snug">{pattern.description}</p>
          <p className="text-[11px] text-amber-500/70 mt-1">→ {pattern.prevention_rule}</p>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span className="text-[10px] font-mono text-zinc-600">{pattern.occurrences}×</span>
          <AutoInjectToggle patternId={pattern.id} initialValue={pattern.auto_inject} />
        </div>
      </div>
    </div>
  );
}

function AutoInjectToggle({
  patternId,
  initialValue,
}: {
  patternId: string;
  initialValue: boolean;
}) {
  // FIX #5 (Rev 7) — Converted from uncontrolled (defaultChecked) to controlled (checked).
  //
  // The previous `defaultChecked={initialValue}` only set the initial render state
  // and was never read again after mount. If the server value changed (another tab,
  // Hunter itself, or a 30s poll returning fresh data), the Switch stayed stuck at
  // its original value — silently out of sync with the DB.
  //
  // Now: local `checked` state mirrors the server truth. useEffect syncs it when
  // the parent query data refreshes. The optimistic update (setChecked before PATCH)
  // gives instant visual feedback; on PATCH failure it reverts to the pre-click value.
  //
  // FIX #8 (Rev 4) — Error handling retained: failed PATCH logs the error and
  // invalidates queries so the UI reverts to DB truth on the next refetch.
  const [checked, setChecked] = useState(initialValue);
  const queryClient = useQueryClient();

  // Sync with fresh data from polling refetch
  useEffect(() => {
    setChecked(initialValue);
  }, [initialValue]);

  const handleToggle = async (next: boolean) => {
    setChecked(next); // Optimistic update — instant visual feedback

    const res = await fetch(`/api/hunter/patterns/${patternId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ auto_inject: next }),
    });

    if (!res.ok) {
      setChecked(!next); // Revert to pre-click value on failure
      console.error(
        `AutoInjectToggle PATCH failed (${res.status}):`,
        await res.text().catch(() => "(no body)")
      );
    }

    // Refresh both caches regardless — success updates to new truth, failure reverts
    queryClient.invalidateQueries({ queryKey: ["hunter-dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["hunter-patterns"] });
  };

  return (
    <Switch
      checked={checked}
      onCheckedChange={handleToggle}
      className="scale-75 data-[state=checked]:bg-amber-500"
    />
  );
}

function DecisionList({
  decisions,
  loading,
}: {
  decisions: DashboardData["recent_decisions"];
  loading: boolean;
}) {
  return (
    <Card className="bg-zinc-900 border-zinc-800">
      <CardHeader className="pb-3">
        <CardTitle className="text-xs font-mono text-zinc-400 tracking-widest uppercase">
          Recent Decisions
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-14 bg-zinc-800" />
          ))
        ) : decisions.length === 0 ? (
          <p className="text-zinc-600 text-sm">No decisions logged</p>
        ) : (
          decisions.map((d) => (
            <div
              key={d.id}
              className="rounded-md bg-zinc-800/40 p-3 border border-zinc-700/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-zinc-300 leading-snug line-clamp-2">{d.decision}</p>
                  <p className="text-[11px] text-zinc-600 mt-1">
                    {formatDistanceToNow(new Date(d.decided_at), { addSuffix: true })}
                  </p>
                </div>
                <div className="flex flex-col gap-1 shrink-0">
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      d.reversible
                        ? "border-emerald-500/40 text-emerald-400"
                        : "border-red-500/40 text-red-400"
                    }`}
                  >
                    {d.reversible ? "rev" : "final"}
                  </Badge>
                  {d.escalated_to_g && (
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-400">
                      G
                    </Badge>
                  )}
                </div>
              </div>
              {d.outcome && (
                <p className="text-[11px] text-emerald-400/70 mt-1.5 border-t border-zinc-700/30 pt-1.5">
                  → {d.outcome}
                </p>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
