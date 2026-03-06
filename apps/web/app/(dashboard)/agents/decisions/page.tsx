'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Scale, Search, CheckCircle2, XCircle, AlertCircle, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Decision {
  id: string;
  title: string;
  outcome: string;
  reasoning: string;
  created_at: string;
}

const outcomeConfig: Record<string, { icon: typeof CheckCircle2; color: string; bg: string }> = {
  approved: { icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50' },
  rejected: { icon: XCircle, color: 'text-red-600', bg: 'bg-red-50' },
  deferred: { icon: Clock, color: 'text-amber-600', bg: 'bg-amber-50' },
  escalated: { icon: AlertCircle, color: 'text-violet-600', bg: 'bg-violet-50' },
};

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AgentsDecisionsPage() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Simple debounce
  const handleSearch = (value: string) => {
    setSearch(value);
    clearTimeout((globalThis as Record<string, ReturnType<typeof setTimeout>>).__decisionSearchTimeout);
    (globalThis as Record<string, ReturnType<typeof setTimeout>>).__decisionSearchTimeout = setTimeout(
      () => setDebouncedSearch(value),
      300
    );
  };

  const { data: decisions = [], isLoading } = useQuery<Decision[]>({
    queryKey: ['agents-decisions', debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      params.set('limit', '100');
      return fetch(`/api/agents/decisions?${params}`).then((r) => r.json());
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-100 text-violet-600">
            <Scale className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Decisions</h1>
            <p className="text-sm text-muted-foreground">
              Chronological decision log with outcomes and reasoning
            </p>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search decisions..."
          value={search}
          onChange={(e) => handleSearch(e.target.value)}
          className="w-full rounded-md border border-border bg-card py-2 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-violet-300"
        />
      </div>

      {/* Timeline */}
      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : decisions.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-12 text-center">
          <Scale className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 text-sm text-muted-foreground">
            {search ? 'No decisions match your search.' : 'No decisions recorded yet.'}
          </p>
        </div>
      ) : (
        <div className="relative">
          {/* Timeline line */}
          <div className="absolute left-[19px] top-0 h-full w-px bg-border" />

          <div className="space-y-4">
            {decisions.map((decision) => {
              const outcome = decision.outcome?.toLowerCase() ?? '';
              const cfg = outcomeConfig[outcome] ?? {
                icon: AlertCircle,
                color: 'text-muted-foreground',
                bg: 'bg-muted',
              };
              const Icon = cfg.icon;

              return (
                <div key={decision.id} className="relative flex gap-4 pl-1">
                  {/* Timeline dot */}
                  <div
                    className={cn(
                      'relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-white',
                      cfg.bg
                    )}
                  >
                    <Icon className={cn('h-4 w-4', cfg.color)} />
                  </div>

                  {/* Content */}
                  <div className="flex-1 rounded-lg border border-border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold">{decision.title}</h3>
                        <span
                          className={cn(
                            'mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium capitalize',
                            cfg.bg,
                            cfg.color
                          )}
                        >
                          {decision.outcome}
                        </span>
                      </div>
                      <time className="shrink-0 text-xs text-muted-foreground">
                        {formatDate(decision.created_at)}
                      </time>
                    </div>
                    {decision.reasoning && (
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {decision.reasoning}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
