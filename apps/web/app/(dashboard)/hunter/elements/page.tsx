"use client";

import { useQuery } from "@tanstack/react-query";
import {
  RadarChart, PolarGrid, PolarAngleAxis, Radar,
  ResponsiveContainer, LineChart, Line, XAxis, YAxis,
  Tooltip, Legend, CartesianGrid,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format } from "date-fns";

type ElementRow = {
  element: string;
  score: number;
  computed_at: string;
};

const ELEMENT_COLORS: Record<string, string> = {
  state:       "#f59e0b",
  capacity:    "#06b6d4",
  authority:   "#8b5cf6",
  programming: "#ec4899",
  focus:       "#10b981",
  connection:  "#f97316",
  purpose:     "#6366f1",
  growth:      "#14b8a6",
};

const ELEMENTS = ["state","capacity","authority","programming","focus","connection","purpose","growth"];

export default function HunterElements() {
  // FIX #1 — API returns ElementRow[] (array), not Record<string, ElementRow>.
  // Typed correctly as array; converted to map via Object.fromEntries below.
  const { data: latestArray, isError: isLatestError } = useQuery<ElementRow[]>({
    queryKey: ["hunter-elements-latest"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/elements/latest");
      if (!r.ok) throw new Error(`Elements latest API error ${r.status}`);
      return r.json();
    },
    staleTime: 60_000,
  });

  // Convert array → lookup map once; all downstream code uses latestMap[element]
  const latestMap: Record<string, ElementRow> = Object.fromEntries(
    (latestArray ?? []).map((r) => [r.element, r])
  );

  // History for line charts
  const { data: history, isError: isHistoryError } = useQuery<ElementRow[]>({
    queryKey: ["hunter-elements-history"],
    queryFn: async () => {
      const r = await fetch("/api/hunter/elements?days=30");
      if (!r.ok) throw new Error(`Elements history API error ${r.status}`);
      return r.json();
    },
    staleTime: 60_000,
  });

  // Build radar data — scores now come from the correctly-typed map
  const radarData = ELEMENTS.map((el) => ({
    element: el.charAt(0).toUpperCase() + el.slice(1),
    score: latestMap[el]?.score ?? 0,
    fullMark: 10,
  }));

  // Build line chart data: group by date, pivot element scores
  const lineData = buildLineData(history ?? []);

  if (isLatestError || isHistoryError) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 flex items-center justify-center">
        <p className="text-red-500 font-mono">Failed to load element data</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-mono text-zinc-50">Element History</h1>
        <p className="text-sm text-zinc-500 mt-1">30-day trend across all 8 dimensions</p>
      </div>

      {/* Radar Chart */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-xs font-mono text-amber-400 tracking-widest uppercase">
            Current State — Radar
          </CardTitle>
        </CardHeader>
        <CardContent className="flex justify-center">
          <ResponsiveContainer width="100%" height={320}>
            <RadarChart data={radarData} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
              <PolarGrid stroke="#3f3f46" />
              <PolarAngleAxis
                dataKey="element"
                tick={{ fill: "#a1a1aa", fontSize: 11, fontFamily: "monospace" }}
              />
              <Radar
                name="Score"
                dataKey="score"
                stroke="#f59e0b"
                fill="#f59e0b"
                fillOpacity={0.15}
                strokeWidth={2}
              />
            </RadarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Line Chart */}
      <Card className="bg-zinc-900 border-zinc-800">
        <CardHeader>
          <CardTitle className="text-xs font-mono text-amber-400 tracking-widest uppercase">
            30-Day Trends
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={lineData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
              <XAxis
                dataKey="date"
                tick={{ fill: "#71717a", fontSize: 10, fontFamily: "monospace" }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 10]}
                tick={{ fill: "#71717a", fontSize: 10, fontFamily: "monospace" }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#18181b",
                  border: "1px solid #3f3f46",
                  borderRadius: "6px",
                  fontSize: "11px",
                  fontFamily: "monospace",
                }}
                labelStyle={{ color: "#a1a1aa" }}
              />
              <Legend
                iconType="circle"
                iconSize={8}
                wrapperStyle={{ fontSize: "11px", fontFamily: "monospace" }}
              />
              {ELEMENTS.map((el) => (
                <Line
                  key={el}
                  type="monotone"
                  dataKey={el}
                  stroke={ELEMENT_COLORS[el]}
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls
                  name={el.charAt(0).toUpperCase() + el.slice(1)}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Per-element cards — use latestMap for correct lookups */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {ELEMENTS.map((el) => {
          const row = latestMap[el]; // FIX #1: was latest?.[el] on an array → always undefined
          return (
            <div key={el} className="rounded-lg bg-zinc-900 border border-zinc-800 p-4">
              <div
                className="text-[11px] font-mono tracking-widest uppercase mb-2"
                style={{ color: ELEMENT_COLORS[el] }}
              >
                {el}
              </div>
              <div className="text-3xl font-mono font-bold text-zinc-100">
                {row ? row.score.toFixed(1) : "—"}
              </div>
              {row && (
                <div className="text-[10px] text-zinc-600 mt-1">
                  {format(new Date(row.computed_at), "MMM d, HH:mm")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function buildLineData(history: ElementRow[]): Record<string, unknown>[] {
  // FIX #10 (Rev 7) — Replace last-write-wins with per-element daily averaging.
  //
  // Previously: byDate[sortKey][row.element] = row.score
  // If multiple sessions existed on the same day, later scores silently overwrote
  // earlier ones. Chart data was incomplete for any multi-session day.
  //
  // Now: track sum + count per element per day, compute mean before charting.
  // Scores are rounded to 2 decimal places to avoid float noise in tooltips.
  //
  // FIX #13 (Rev 8) — Use the browser's local timezone for date grouping.
  // date-fns format() converts to local timezone, but Supabase stores UTC.
  // In UTC-8, a session ending at 23:00 local (07:00 UTC next day) would be
  // split into a different chart bucket than its siblings if the server is in
  // a different timezone. Intl.DateTimeFormat resolves the local IANA timezone
  // so grouping always matches the user's calendar day.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const byDate: Record<string, {
    label: string;
    sums: Record<string, number>;
    counts: Record<string, number>;
  }> = {};

  for (const row of history) {
    const d = new Date(row.computed_at);
    // Format in the browser's local timezone for correct day boundaries
    const sortKey = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const label   = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "2-digit", day: "2-digit" }).format(d);
    if (!byDate[sortKey]) byDate[sortKey] = { label, sums: {}, counts: {} };
    byDate[sortKey].sums[row.element]   = (byDate[sortKey].sums[row.element]   ?? 0) + row.score;
    byDate[sortKey].counts[row.element] = (byDate[sortKey].counts[row.element] ?? 0) + 1;
  }

  return Object.entries(byDate)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { label, sums, counts }]) => ({
      date: label,
      ...Object.fromEntries(
        Object.keys(sums).map((el) => [
          el,
          // Round to 2dp to keep tooltip values clean
          +(sums[el] / counts[el]).toFixed(2),
        ])
      ),
    }));
}
