"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { format } from "date-fns";

type Decision = {
  id: string;
  situation: string;
  decision: string;
  reasoning?: string;
  confidence: number;
  reversible: boolean;
  framework_used?: string;
  escalated_to_g: boolean;
  outcome?: string;
  outcome_aligned?: boolean;
  decided_at: string;
};

export default function HunterDecisions() {
  const qc = useQueryClient();

  const { data: decisions = [], isLoading, isError } = useQuery<Decision[]>({
    queryKey: ["hunter-decisions"],
    queryFn: async () => {
      // FIX (Rev 8b) — check res.ok; caught by test_patterns.py TestFetchSafety
      const r = await fetch("/api/hunter/decisions?limit=50");
      if (!r.ok) throw new Error(`Decisions API error ${r.status}`);
      return r.json();
    },
    staleTime: 30_000,
  });

  // FIX #2 (Rev 8) — Track which specific decision ID is being saved rather than
  // using logOutcome.isPending globally. The previous approach shared a single
  // isPending flag across all DecisionCards: clicking "Aligned" on card A disabled
  // the outcome buttons on every other card in the list and showed "Saving..." on
  // all of them simultaneously, preventing the user from logging outcomes in
  // parallel. Now only the card whose ID matches pendingId is affected.
  const [pendingId, setPendingId] = useState<string | null>(null);

  // FIX #9 (Rev 4) — mutationFn now checks res.ok before treating the response
  // as a success. Previously fetch().then(r => r.json()) would succeed even on
  // 4xx/5xx responses (fetch() doesn't throw on HTTP errors), so onSuccess fired
  // and the cache was invalidated even when the outcome was never saved to the DB.
  const logOutcome = useMutation({
    mutationFn: async ({
      id, outcome, aligned,
    }: { id: string; outcome: string; aligned: boolean }) => {
      setPendingId(id); // FIX #2: mark this specific card as pending
      const res = await fetch(`/api/hunter/decisions/${id}/outcome`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome, outcome_aligned: aligned }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Failed to log outcome (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hunter-decisions"] }),
    onError: (err) => console.error("Outcome log failed:", err.message),
    onSettled: () => setPendingId(null), // FIX #2: always clear on finish
  });
  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-mono text-zinc-50">Decision Journal</h1>
        <p className="text-sm text-zinc-500 mt-1">{decisions.length} decisions logged</p>
      </div>

      {/* Timeline */}
      <div className="relative">
        {/* Vertical line */}
        <div className="absolute left-4 top-0 bottom-0 w-px bg-zinc-800" />

        <div className="space-y-4 ml-12">
          {isError ? (
            <p className="text-center py-16 text-red-500 font-mono">Failed to load decisions</p>
          ) : isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-24 rounded-lg bg-zinc-900 border border-zinc-800 animate-pulse" />
            ))
          ) : decisions.length === 0 ? (
            <div className="text-center py-16 text-zinc-600 font-mono">No decisions logged</div>
          ) : (
            decisions.map((d) => (
              <DecisionCard
                key={d.id}
                decision={d}
                onLogOutcome={(outcome, aligned) =>
                  logOutcome.mutate({ id: d.id, outcome, aligned })
                }
                isLoggingOutcome={pendingId === d.id}  // FIX #2 (Rev 8): per-card flag
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function DecisionCard({
  decision: d,
  onLogOutcome,
  isLoggingOutcome,  // FIX #9 (Rev 7) — disable submit buttons during mutation flight
}: {
  decision: Decision;
  onLogOutcome: (outcome: string, aligned: boolean) => void;
  isLoggingOutcome: boolean;
}) {
  const [showOutcomeForm, setShowOutcomeForm] = useState(false);
  const [outcomeText, setOutcomeText] = useState("");
  // FIX #9 — Removed dead `aligned` state. It was initialised to `true` and
  // setAligned() was never called anywhere. The submit buttons already hard-code
  // the aligned value (true / false) directly in their onClick handlers.

  const confidencePct = Math.round(d.confidence * 100);

  return (
    <div className="relative">
      {/* Timeline dot */}
      <div className="absolute -left-[3.25rem] top-5 h-2.5 w-2.5 rounded-full border-2 border-zinc-700 bg-zinc-950" />

      <Card className="bg-zinc-900 border-zinc-800 hover:border-zinc-700 transition-colors">
        <CardContent className="p-4 space-y-3">
          {/* Meta row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-mono text-zinc-500">
                {format(new Date(d.decided_at), "MMM d, yyyy · HH:mm")}
              </span>

              <Badge
                variant="outline"
                className={`text-[10px] ${
                  d.reversible
                    ? "border-emerald-500/40 text-emerald-400"
                    : "border-red-500/40 text-red-400"
                }`}
              >
                {d.reversible ? "Reversible" : "Final"}
              </Badge>

              {d.escalated_to_g && (
                <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-400">
                  Escalated to G
                </Badge>
              )}

              {d.framework_used && (
                <Badge variant="outline" className="text-[10px] border-zinc-600 text-zinc-500">
                  {d.framework_used}
                </Badge>
              )}
            </div>

            <span className="text-[11px] font-mono text-zinc-600 shrink-0">
              {confidencePct}% confidence
            </span>
          </div>

          {/* Situation */}
          <div>
            <div className="text-[10px] text-zinc-600 uppercase tracking-wider font-mono mb-1">Situation</div>
            <p className="text-xs text-zinc-400 leading-relaxed">{d.situation}</p>
          </div>

          {/* Decision */}
          <div>
            <div className="text-[10px] text-zinc-600 uppercase tracking-wider font-mono mb-1">Decision</div>
            <p className="text-sm text-zinc-200 font-medium leading-relaxed">{d.decision}</p>
          </div>

          {/* Reasoning */}
          {d.reasoning && (
            <div className="bg-zinc-800/50 rounded p-2.5">
              <p className="text-xs text-zinc-500 leading-relaxed">{d.reasoning}</p>
            </div>
          )}

          {/* Outcome */}
          {d.outcome ? (
            <div className={`flex items-start gap-2 rounded p-2.5 border ${
              d.outcome_aligned === true
                ? "border-emerald-500/20 bg-emerald-500/5"
                : d.outcome_aligned === false
                ? "border-red-500/20 bg-red-500/5"
                : "border-zinc-700/50 bg-zinc-800/30"
            }`}>
              <span className={`text-sm ${
                d.outcome_aligned === true ? "text-emerald-400" :
                d.outcome_aligned === false ? "text-red-400" : "text-zinc-400"
              }`}>
                {d.outcome_aligned === true ? "✓" : d.outcome_aligned === false ? "✗" : "→"}
              </span>
              <p className="text-xs text-zinc-400 leading-relaxed">{d.outcome}</p>
            </div>
          ) : (
            !showOutcomeForm ? (
              <button
                onClick={() => setShowOutcomeForm(true)}
                className="text-[11px] font-mono text-amber-500/60 hover:text-amber-400 transition-colors"
              >
                + Log outcome
              </button>
            ) : (
              <div className="space-y-2 pt-1">
                <Input
                  value={outcomeText}
                  onChange={(e) => setOutcomeText(e.target.value)}
                  placeholder="What happened?"
                  className="bg-zinc-800 border-zinc-700 text-zinc-100 text-xs h-8"
                  autoFocus
                />
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() => { onLogOutcome(outcomeText, true); setShowOutcomeForm(false); }}
                    disabled={!outcomeText.trim() || isLoggingOutcome}  // FIX #9
                    className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-500 font-mono"
                  >
                    {isLoggingOutcome ? "Saving..." : "✓ Aligned"}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => { onLogOutcome(outcomeText, false); setShowOutcomeForm(false); }}
                    disabled={!outcomeText.trim() || isLoggingOutcome}  // FIX #9
                    className="h-7 text-[11px] font-mono"
                  >
                    {isLoggingOutcome ? "Saving..." : "✗ Misaligned"}
                  </Button>
                  <button
                    onClick={() => { setShowOutcomeForm(false); setOutcomeText(""); }}  // FIX #6 (Rev 8): clear draft on cancel
                    className="text-[11px] text-zinc-600 hover:text-zinc-400 font-mono"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )
          )}
        </CardContent>
      </Card>
    </div>
  );
}
