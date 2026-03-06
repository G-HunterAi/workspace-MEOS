"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";
import { Plus, CheckCircle, Clock, AlertCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

type Task = {
  id: string;
  title: string;
  description?: string;
  status: "pending" | "in_progress" | "blocked" | "done";
  priority: number;
  project?: string;
  due_at?: string;
  created_at: string;
};

const STATUS_TABS = ["pending", "in_progress", "blocked", "done"] as const;

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  in_progress: "In Flight",
  blocked: "Blocked",
  done: "Done",
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  pending: <Clock className="h-3 w-3" />,
  in_progress: <AlertCircle className="h-3 w-3" />,
  blocked: <AlertCircle className="h-3 w-3 text-red-400" />,
  done: <CheckCircle className="h-3 w-3 text-emerald-400" />,
};

const PRIORITY_STYLES: Record<number, string> = {
  1: "bg-red-500/20 text-red-400 border-red-500/30",
  2: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  3: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  4: "bg-zinc-700/50 text-zinc-400 border-zinc-600/30",
  5: "bg-zinc-800/50 text-zinc-500 border-zinc-700/30",
};

export default function HunterTasks() {
  const [activeStatus, setActiveStatus] = useState<string>("pending");
  const [addOpen, setAddOpen] = useState(false);
  const qc = useQueryClient();

  const { data: tasks = [], isLoading, isError } = useQuery<Task[]>({
    queryKey: ["hunter-tasks", activeStatus],
    queryFn: async () => {
      const r = await fetch(`/api/hunter/tasks?status=${activeStatus}`);
      if (!r.ok) throw new Error(`Tasks API error ${r.status}`);
      return r.json();
    },
    staleTime: 30_000,
  });

  // FIX B (Rev 5) — mutationFn now checks res.ok. Previously .then(r => r.json())
  // succeeded even on 4xx/5xx responses (fetch() doesn't throw on HTTP errors),
  // so onSuccess fired and the task list refreshed even when the update was rejected.
  const updateTask = useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Record<string, unknown> }) => {
      const res = await fetch(`/api/hunter/tasks/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Failed to update task (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hunter-tasks"] }),
    onError: (err) => console.error("Task update failed:", err.message),
  });

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold font-mono text-zinc-50">Task Queue</h1>
          <p className="text-sm text-zinc-500 mt-1">{tasks.length} tasks in view</p>
        </div>

        <Sheet open={addOpen} onOpenChange={setAddOpen}>
          <SheetTrigger asChild>
            <Button
              size="sm"
              className="bg-amber-500 hover:bg-amber-400 text-black font-mono font-bold"
            >
              <Plus className="h-4 w-4 mr-1" /> Add Task
            </Button>
          </SheetTrigger>
          <SheetContent className="bg-zinc-900 border-zinc-700">
            <SheetHeader>
              <SheetTitle className="text-zinc-100 font-mono">New Task</SheetTitle>
            </SheetHeader>
            <AddTaskForm
              onSuccess={() => {
                setAddOpen(false);
                qc.invalidateQueries({ queryKey: ["hunter-tasks"] });
              }}
            />
          </SheetContent>
        </Sheet>
      </div>

      {/* Status Tabs */}
      <div className="flex gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800 w-fit">
        {STATUS_TABS.map((s) => (
          <button
            key={s}
            onClick={() => setActiveStatus(s)}
            className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${
              activeStatus === s
                ? "bg-amber-500 text-black font-bold"
                : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      {/* Task List */}
      <div className="space-y-2">
        {isError ? (
          <p className="text-center py-16 text-red-500 font-mono">Failed to load tasks</p>
        ) : isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-16 rounded-lg bg-zinc-900 border border-zinc-800 animate-pulse" />
          ))
        ) : tasks.length === 0 ? (
          <div className="text-center py-16 text-zinc-600 font-mono">
            No {STATUS_LABELS[activeStatus].toLowerCase()} tasks
          </div>
        ) : (
          tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              onUpdateStatus={(status) =>
                updateTask.mutate({ id: task.id, updates: { status } })
              }
              isUpdating={updateTask.isPending}  // FIX #12 (Rev 8): disable buttons during flight
            />
          ))
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function TaskRow({
  task,
  onUpdateStatus,
  isUpdating,  // FIX #12 (Rev 8) — disable all action buttons while any mutation is in flight
}: {
  task: Task;
  onUpdateStatus: (status: string) => void;
  isUpdating: boolean;
}) {
  return (
    <div className="flex items-center gap-4 p-4 rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors group">
      {/* Priority badge */}
      <span
        className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-mono font-bold shrink-0 ${
          PRIORITY_STYLES[task.priority] ?? PRIORITY_STYLES[4]
        }`}
      >
        P{task.priority}
      </span>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="text-sm text-zinc-200 font-medium truncate">{task.title}</div>
        <div className="flex items-center gap-3 mt-0.5">
          {task.project && (
            <span className="text-[11px] text-amber-500/60 font-mono">{task.project}</span>
          )}
          <span className="text-[11px] text-zinc-600">
            {formatDistanceToNow(new Date(task.created_at), { addSuffix: true })}
          </span>
        </div>
      </div>

      {/* Status controls — FIX #12: disabled while isUpdating to prevent double-fire */}
      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
        {task.status !== "done" && (
          <button
            onClick={() => onUpdateStatus("done")}
            disabled={isUpdating}
            className="text-[11px] font-mono text-emerald-400 hover:text-emerald-300 border border-emerald-500/30 hover:border-emerald-400/60 rounded px-2 py-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ✓ Done
          </button>
        )}
        {task.status === "pending" && (
          <button
            onClick={() => onUpdateStatus("in_progress")}
            disabled={isUpdating}
            className="text-[11px] font-mono text-amber-400 hover:text-amber-300 border border-amber-500/30 hover:border-amber-400/60 rounded px-2 py-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            → Start
          </button>
        )}
        {task.status !== "blocked" && task.status !== "done" && (
          <button
            onClick={() => onUpdateStatus("blocked")}
            disabled={isUpdating}
            className="text-[11px] font-mono text-red-400/60 hover:text-red-400 border border-red-500/20 hover:border-red-500/40 rounded px-2 py-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Block
          </button>
        )}
      </div>

      {/* Status indicator */}
      <div className="text-zinc-600 shrink-0">
        {STATUS_ICONS[task.status]}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function AddTaskForm({ onSuccess }: { onSuccess: () => void }) {
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  const [priority, setPriority] = useState(3);
  const [loading, setLoading] = useState(false);
  // FIX #5 — Added error state so the user sees feedback on server failure.
  // Previously onSuccess() was always called regardless of HTTP status.
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!title.trim()) return;
    setLoading(true);
    setError(null);
    try {
      // FIX #5 — Check response status before calling onSuccess().
      // fetch() doesn't throw on 4xx/5xx; without this check the sheet
      // closed and the cache was invalidated even when the task was never created.
      const res = await fetch("/api/hunter/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), project: project || undefined, priority }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(body.error ?? `Server error (${res.status})`);
        return;
      }
      // FIX #7 (Rev 8) — Reset form fields before closing so re-opening shows a blank form.
      // Previously the sheet closed with stale values; re-opening showed the last submitted
      // task pre-filled, making accidental duplicates easy to create.
      setTitle("");
      setProject("");
      setPriority(3);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 mt-6">
      <div className="space-y-1.5">
        <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider">Title</label>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Task description..."
          className="bg-zinc-800 border-zinc-700 text-zinc-100"
          onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          autoFocus
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider">Project</label>
        <Input
          value={project}
          onChange={(e) => setProject(e.target.value)}
          placeholder="Optional project name"
          className="bg-zinc-800 border-zinc-700 text-zinc-100"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-mono text-zinc-400 uppercase tracking-wider">Priority</label>
        <div className="flex gap-2">
          {[1, 2, 3, 4, 5].map((p) => (
            <button
              key={p}
              onClick={() => setPriority(p)}
              className={`flex-1 py-2 rounded text-sm font-mono font-bold border transition-colors ${
                priority === p
                  ? PRIORITY_STYLES[p] + " border-current"
                  : "border-zinc-700 text-zinc-600 hover:text-zinc-400"
              }`}
            >
              P{p}
            </button>
          ))}
        </div>
      </div>

      {/* FIX #5 — Error message displayed when submission fails */}
      {error && (
        <p className="text-xs text-red-400 font-mono bg-red-500/10 border border-red-500/20 rounded px-3 py-2">
          ✗ {error}
        </p>
      )}

      <Button
        onClick={handleSubmit}
        disabled={!title.trim() || loading}
        className="w-full bg-amber-500 hover:bg-amber-400 text-black font-mono font-bold mt-4"
      >
        {loading ? "Adding..." : "Add Task"}
      </Button>
    </div>
  );
}
