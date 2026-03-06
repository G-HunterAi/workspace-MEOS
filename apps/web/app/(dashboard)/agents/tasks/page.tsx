'use client';

import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  DragOverlay,
  closestCorners,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ListTodo, GripVertical, Filter } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Task {
  id: string;
  title: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  created_at: string;
  completed_at: string | null;
}

const COLUMNS = [
  { id: 'backlog', label: 'Backlog', color: 'text-gray-600', dotColor: 'bg-gray-400' },
  { id: 'in_progress', label: 'In Progress', color: 'text-violet-600', dotColor: 'bg-violet-500' },
  { id: 'review', label: 'Review', color: 'text-amber-600', dotColor: 'bg-amber-500' },
  { id: 'done', label: 'Done', color: 'text-emerald-600', dotColor: 'bg-emerald-500' },
] as const;

const priorityConfig: Record<string, { bg: string; label: string }> = {
  P0: { bg: 'bg-red-100 text-red-700', label: 'P0' },
  P1: { bg: 'bg-orange-100 text-orange-700', label: 'P1' },
  P2: { bg: 'bg-yellow-100 text-yellow-700', label: 'P2' },
  P3: { bg: 'bg-gray-100 text-gray-600', label: 'P3' },
};

function TaskCard({ task, isDragging }: { task: Task; isDragging?: boolean }) {
  const pCfg = priorityConfig[task.priority] ?? priorityConfig.P3!;
  return (
    <div
      className={cn(
        'rounded-md border border-border bg-card p-3 shadow-sm',
        isDragging && 'shadow-lg ring-2 ring-violet-300'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium leading-snug">{task.title}</p>
        <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold', pCfg.bg)}>
          {pCfg.label}
        </span>
      </div>
      {task.assigned_to && (
        <p className="mt-1.5 text-xs text-muted-foreground">→ {task.assigned_to}</p>
      )}
    </div>
  );
}

function SortableTask({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { task },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes}>
      <div className="group relative">
        <div
          className="absolute left-0 top-0 flex h-full w-6 cursor-grab items-center justify-center opacity-0 transition-opacity group-hover:opacity-100"
          {...listeners}
        >
          <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
        </div>
        <div className="pl-2">
          <TaskCard task={task} />
        </div>
      </div>
    </div>
  );
}

function Column({
  column,
  tasks,
}: {
  column: (typeof COLUMNS)[number];
  tasks: Task[];
}) {
  return (
    <div className="flex min-h-[400px] flex-col rounded-lg border border-border bg-muted/30 p-3">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={cn('h-2.5 w-2.5 rounded-full', column.dotColor)} />
          <h3 className={cn('text-sm font-semibold', column.color)}>{column.label}</h3>
        </div>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {tasks.length}
        </span>
      </div>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="flex-1 space-y-2">
          {tasks.map((task) => (
            <SortableTask key={task.id} task={task} />
          ))}
          {tasks.length === 0 && (
            <div className="flex h-20 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
              No tasks
            </div>
          )}
        </div>
      </SortableContext>
    </div>
  );
}

export default function AgentsTasksPage() {
  const queryClient = useQueryClient();
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [agentFilter, setAgentFilter] = useState<string>('all');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor)
  );

  const { data: allTasks = [], isLoading } = useQuery<Task[]>({
    queryKey: ['agents-tasks-all'],
    queryFn: () => fetch('/api/agents/tasks?status=all&limit=500').then((r) => r.json()),
    refetchInterval: 30000,
  });

  const updateTask = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      fetch(`/api/agents/tasks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents-tasks-all'] });
    },
  });

  // Get unique agents for filter
  const agents = useMemo(() => {
    const set = new Set(allTasks.map((t) => t.assigned_to).filter(Boolean) as string[]);
    return Array.from(set).sort();
  }, [allTasks]);

  const filteredTasks = useMemo(() => {
    if (agentFilter === 'all') return allTasks;
    return allTasks.filter((t) => t.assigned_to === agentFilter);
  }, [allTasks, agentFilter]);

  const tasksByColumn = useMemo(() => {
    const grouped: Record<string, Task[]> = {
      backlog: [],
      in_progress: [],
      review: [],
      done: [],
    };
    for (const task of filteredTasks) {
      const col = grouped[task.status];
      if (col) col.push(task);
      else grouped.backlog!.push(task);
    }
    return grouped;
  }, [filteredTasks]);

  function handleDragStart(event: DragStartEvent) {
    const task = allTasks.find((t) => t.id === event.active.id);
    if (task) setActiveTask(task);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveTask(null);
    const { active, over } = event;
    if (!over) return;

    // Find which column the task was dropped into
    const task = allTasks.find((t) => t.id === active.id);
    if (!task) return;

    // Check if dropped over a column or over another task
    let targetStatus: string | null = null;

    // If dropped over a task, get that task's status
    const overTask = allTasks.find((t) => t.id === over.id);
    if (overTask) {
      targetStatus = overTask.status;
    } else {
      // Dropped over a column directly
      targetStatus = over.id as string;
    }

    if (targetStatus && targetStatus !== task.status) {
      // Optimistic update
      queryClient.setQueryData<Task[]>(['agents-tasks-all'], (old) =>
        old?.map((t) => (t.id === task.id ? { ...t, status: targetStatus } : t))
      );
      updateTask.mutate({ id: task.id, status: targetStatus });
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-100 text-violet-600">
            <ListTodo className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Task Board</h1>
            <p className="text-sm text-muted-foreground">
              Drag tasks between columns to update status
            </p>
          </div>
        </div>

        {/* Agent Filter */}
        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-muted-foreground" />
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground"
          >
            <option value="all">All Agents</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Kanban Board */}
      {isLoading ? (
        <div className="grid grid-cols-4 gap-4">
          {COLUMNS.map((col) => (
            <div key={col.id} className="h-96 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((col) => (
              <Column key={col.id} column={col} tasks={tasksByColumn[col.id] ?? []} />
            ))}
          </div>
          <DragOverlay>
            {activeTask ? <TaskCard task={activeTask} isDragging /> : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
