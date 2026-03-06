'use client';

import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Radio, Zap, AlertTriangle, CheckCircle2, MessageSquare, Cpu, RefreshCw, Bot } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AgentEvent {
  id: string;
  type: string;
  agent_id: string;
  payload: string;
  created_at: string;
}

const eventTypeConfig: Record<string, { icon: typeof Zap; color: string; bg: string; border: string }> = {
  task_started: { icon: Zap, color: 'text-violet-600', bg: 'bg-violet-50', border: 'border-violet-200' },
  task_completed: { icon: CheckCircle2, color: 'text-emerald-600', bg: 'bg-emerald-50', border: 'border-emerald-200' },
  error: { icon: AlertTriangle, color: 'text-red-600', bg: 'bg-red-50', border: 'border-red-200' },
  warning: { icon: AlertTriangle, color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200' },
  decision: { icon: MessageSquare, color: 'text-blue-600', bg: 'bg-blue-50', border: 'border-blue-200' },
  heartbeat: { icon: Cpu, color: 'text-gray-500', bg: 'bg-gray-50', border: 'border-gray-200' },
  status_change: { icon: RefreshCw, color: 'text-indigo-600', bg: 'bg-indigo-50', border: 'border-indigo-200' },
  agent_spawn: { icon: Bot, color: 'text-violet-600', bg: 'bg-violet-50', border: 'border-violet-200' },
};

function formatTimestamp(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function parsePayload(payload: string): Record<string, unknown> | null {
  try {
    return JSON.parse(payload) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export default function AgentsWarRoomPage() {
  const feedRef = useRef<HTMLDivElement>(null);

  const { data: events = [], isLoading, dataUpdatedAt } = useQuery<AgentEvent[]>({
    queryKey: ['agents-events'],
    queryFn: () => fetch('/api/agents/events?limit=50').then((r) => r.json()),
    refetchInterval: 5000, // Poll every 5 seconds
  });

  // Auto-scroll to top on new events
  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = 0;
    }
  }, [dataUpdatedAt]);

  const lastUpdate = new Date(dataUpdatedAt || Date.now());

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="relative flex h-12 w-12 items-center justify-center rounded-xl bg-violet-100 text-violet-600">
            <Radio className="h-6 w-6" />
            {/* Pulse indicator */}
            <span className="absolute -right-1 -top-1 flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-violet-500" />
            </span>
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">War Room</h1>
            <p className="text-sm text-muted-foreground">
              Live event feed — polling every 5 seconds
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Last update: {formatTimestamp(lastUpdate.toISOString())}
        </div>
      </div>

      {/* Event Feed */}
      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border p-12 text-center">
          <Radio className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="mt-3 text-sm text-muted-foreground">
            No events yet. Waiting for agent activity...
          </p>
        </div>
      ) : (
        <div ref={feedRef} className="max-h-[calc(100vh-220px)] space-y-2 overflow-y-auto">
          {events.map((event, index) => {
            const eventType = event.type?.toLowerCase() ?? 'heartbeat';
            const cfg = eventTypeConfig[eventType] ?? eventTypeConfig.heartbeat!;
            const Icon = cfg.icon;
            const payload = parsePayload(event.payload);

            return (
              <div
                key={event.id}
                className={cn(
                  'flex items-start gap-3 rounded-lg border p-3 transition-colors',
                  cfg.border,
                  cfg.bg,
                  index === 0 && 'ring-1 ring-violet-200'
                )}
              >
                <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', cfg.bg)}>
                  <Icon className={cn('h-3.5 w-3.5', cfg.color)} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cn('text-xs font-semibold uppercase tracking-wider', cfg.color)}>
                      {event.type?.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs text-muted-foreground">•</span>
                    <span className="text-xs text-muted-foreground">
                      {event.agent_id}
                    </span>
                  </div>

                  {payload && (
                    <div className="mt-1">
                      {payload.message ? (
                        <p className="text-sm text-foreground/80">{String(payload.message)}</p>
                      ) : (
                        <pre className="text-xs text-muted-foreground overflow-hidden text-ellipsis">
                          {JSON.stringify(payload, null, 0).slice(0, 200)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>

                <time className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {formatTimestamp(event.created_at)}
                </time>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
