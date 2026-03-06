'use client';

import { useQuery } from '@tanstack/react-query';
import { Bot, Activity, Clock, Users, Wifi, WifiOff, Loader2, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Agent {
  id: string;
  name: string;
  role: string;
  team: string;
  specialty: string;
  status: string;
  last_heartbeat: string;
}

interface Task {
  id: string;
  title: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  created_at: string;
}

function timeAgo(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diffSec = Math.floor((now - then) / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

const statusConfig: Record<string, { dot: string; label: string }> = {
  online: { dot: 'bg-emerald-500', label: 'Online' },
  busy: { dot: 'bg-amber-500', label: 'Busy' },
  offline: { dot: 'bg-red-500', label: 'Offline' },
};

const priorityConfig: Record<string, { color: string; label: string }> = {
  P0: { color: 'bg-red-100 text-red-700', label: 'P0' },
  P1: { color: 'bg-orange-100 text-orange-700', label: 'P1' },
  P2: { color: 'bg-yellow-100 text-yellow-700', label: 'P2' },
  P3: { color: 'bg-gray-100 text-gray-600', label: 'P3' },
};

export default function AgentsFleetPage() {
  const { data: agents = [], isLoading: agentsLoading } = useQuery<Agent[]>({
    queryKey: ['agents'],
    queryFn: () => fetch('/api/agents').then((r) => r.json()),
    refetchInterval: 15000,
  });

  const { data: activeTasks = [], isLoading: tasksLoading } = useQuery<Task[]>({
    queryKey: ['agents-tasks-active'],
    queryFn: () => fetch('/api/agents/tasks?status=in_progress&limit=10').then((r) => r.json()),
    refetchInterval: 10000,
  });

  const online = agents.filter((a) => a.status === 'online').length;
  const busy = agents.filter((a) => a.status === 'busy').length;
  const offline = agents.filter((a) => a.status === 'offline').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-100 text-violet-600">
          <Bot className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Agent Fleet</h1>
          <p className="text-sm text-muted-foreground">
            Mission Control v5 — real-time agent overview
          </p>
        </div>
      </div>

      {/* Health Summary Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total Agents', value: agents.length, icon: Users, color: 'text-violet-600' },
          { label: 'Online', value: online, icon: Wifi, color: 'text-emerald-600' },
          { label: 'Busy', value: busy, icon: Activity, color: 'text-amber-600' },
          { label: 'Offline', value: offline, icon: WifiOff, color: 'text-red-500' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-lg border border-border bg-card p-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{stat.label}</span>
              <stat.icon className={cn('h-4 w-4', stat.color)} />
            </div>
            <div className="mt-1 text-2xl font-bold">
              {agentsLoading ? (
                <div className="h-8 w-12 animate-pulse rounded bg-muted" />
              ) : (
                stat.value
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Agent Grid */}
        <div className="lg:col-span-2">
          <h2 className="mb-3 text-lg font-semibold">Agents</h2>
          {agentsLoading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-32 animate-pulse rounded-lg bg-muted" />
              ))}
            </div>
          ) : agents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-12 text-center">
              <Bot className="mx-auto h-10 w-10 text-muted-foreground/50" />
              <p className="mt-3 text-sm text-muted-foreground">
                No agents found. Ensure MCv5 is running.
              </p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {agents.map((agent) => {
                const cfg = statusConfig[agent.status] ?? statusConfig.offline!;
                return (
                  <div
                    key={agent.id}
                    className="rounded-lg border border-border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-xs font-bold text-violet-700">
                          {agent.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-semibold">{agent.name}</p>
                          <p className="text-xs text-muted-foreground">{agent.role}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className={cn('h-2 w-2 rounded-full', cfg.dot)} />
                        <span className="text-xs text-muted-foreground">{cfg.label}</span>
                      </div>
                    </div>
                    <div className="mt-3 space-y-1">
                      {agent.team && (
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/70">Team:</span> {agent.team}
                        </p>
                      )}
                      {agent.specialty && (
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/70">Specialty:</span>{' '}
                          {agent.specialty}
                        </p>
                      )}
                    </div>
                    <div className="mt-3 flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" />
                      {timeAgo(agent.last_heartbeat)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Task Feed */}
        <div>
          <div className="mb-3 flex items-center gap-2">
            <h2 className="text-lg font-semibold">Active Tasks</h2>
            <Zap className="h-4 w-4 text-violet-500" />
          </div>
          <div className="rounded-lg border border-border bg-card shadow-sm">
            {tasksLoading ? (
              <div className="space-y-3 p-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-12 animate-pulse rounded bg-muted" />
                ))}
              </div>
            ) : activeTasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No active tasks
              </div>
            ) : (
              <div className="divide-y divide-border">
                {activeTasks.map((task) => {
                  const pCfg = priorityConfig[task.priority] ?? priorityConfig.P3!;
                  return (
                    <div key={task.id} className="flex items-center gap-3 px-4 py-3">
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-violet-500" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm">{task.title}</p>
                        {task.assigned_to && (
                          <p className="text-xs text-muted-foreground">
                            → {task.assigned_to}
                          </p>
                        )}
                      </div>
                      <span
                        className={cn(
                          'shrink-0 rounded px-1.5 py-0.5 text-xs font-medium',
                          pCfg.color
                        )}
                      >
                        {pCfg.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
