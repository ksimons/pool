"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { createClient } from "@/lib/supabase/client";
import { STATUSES, agentLabel, type Agent, type Board as BoardRow, type Task, type TaskStatus } from "@/lib/kanban";
import { Header } from "./header";
import { TaskModal } from "./task-modal";
import { AccessPanel } from "./access-panel";

export function Board({ boardId }: { boardId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [board, setBoard] = useState<BoardRow | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [agents, setAgents] = useState<Record<string, Agent>>({});
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [showAccess, setShowAccess] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const agentsRef = useRef(agents);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  const loadAgents = useCallback(async () => {
    const { data } = await supabase.from("agents").select("*");
    setAgents(Object.fromEntries((data ?? []).map((a) => [a.client_id, a])));
  }, [supabase]);

  useEffect(() => {
    supabase
      .from("boards")
      .select("*")
      .eq("id", boardId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else if (!data) setError("Board not found, or you are not a member.");
        setBoard(data);
      });
    supabase
      .from("tasks")
      .select("*")
      .eq("board_id", boardId)
      .order("position")
      .then(({ data, error }) => {
        if (error) setError(error.message);
        setTasks(data ?? []);
      });
    supabase
      .from("agents")
      .select("*")
      .then(({ data }) => setAgents(Object.fromEntries((data ?? []).map((a) => [a.client_id, a]))));
  }, [supabase, boardId]);

  // Live updates from anyone (people or agents) changing tasks on this board.
  useEffect(() => {
    let cancelled = false;
    const channel = supabase.channel(`board:${boardId}`);
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "tasks", filter: `board_id=eq.${boardId}` },
      (payload) => {
        if (payload.eventType === "DELETE") {
          setTasks((prev) => prev.filter((t) => t.id !== (payload.old as Partial<Task>).id));
          return;
        }
        const row = payload.new as Task;
        setTasks((prev) => [...prev.filter((t) => t.id !== row.id), row]);
        const agentIds = [row.updated_by_agent_id, row.assignee_agent_id, row.created_by_agent_id];
        if (agentIds.some((id) => id && !agentsRef.current[id])) loadAgents();
      },
    );
    supabase.realtime.setAuth().then(() => {
      if (!cancelled) channel.subscribe((status) => setLive(status === "SUBSCRIBED"));
    });
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [supabase, boardId, loadAgents]);

  const byStatus = useMemo(() => {
    const groups = Object.fromEntries(STATUSES.map((s) => [s.id, [] as Task[]])) as Record<
      TaskStatus,
      Task[]
    >;
    for (const t of [...tasks].sort((a, b) => a.position - b.position)) groups[t.status].push(t);
    return groups;
  }, [tasks]);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  function onDragStart(e: DragStartEvent) {
    setDraggingId(String(e.active.id));
  }

  async function onDragEnd(e: DragEndEvent) {
    setDraggingId(null);
    const task = tasks.find((t) => t.id === e.active.id);
    const status = e.over?.id as TaskStatus | undefined;
    if (!task || !status || task.status === status) return;
    const column = byStatus[status];
    const position = (column.at(-1)?.position ?? 0) + 1;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status, position } : t)));
    const { error } = await supabase.from("tasks").update({ status, position }).eq("id", task.id);
    if (error) setError(error.message);
  }

  async function addTask(status: "draft" | "todo", title: string) {
    const position = (byStatus[status].at(-1)?.position ?? 0) + 1;
    const { data, error } = await supabase
      .from("tasks")
      .insert({ board_id: boardId, title, position, status })
      .select()
      .single();
    if (error) return setError(error.message);
    setTasks((prev) => [...prev.filter((t) => t.id !== data.id), data]);
  }

  const openTask = tasks.find((t) => t.id === openTaskId) ?? null;
  const draggingTask = tasks.find((t) => t.id === draggingId) ?? null;

  return (
    <div className="flex h-screen flex-col">
      <Header>
        <span className="text-zinc-300">/</span>
        <span className="font-medium text-zinc-900">{board?.name ?? "…"}</span>
        <span
          title={live ? "Live updates on" : "Connecting…"}
          className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-zinc-300"}`}
        />
        <button
          onClick={() => setShowAccess(true)}
          className="ml-auto rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-50"
        >
          People &amp; agents
        </button>
      </Header>
      {error && (
        <p className="border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-700">
          {error}{" "}
          <button className="underline" onClick={() => setError("")}>
            dismiss
          </button>
        </p>
      )}
      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDraggingId(null)}
      >
        <div className="flex flex-1 gap-4 overflow-x-auto p-6">
          {STATUSES.map((s) => (
            <Column
              key={s.id}
              status={s.id}
              label={s.label}
              tasks={byStatus[s.id]}
              agents={agents}
              onOpen={setOpenTaskId}
              onAdd={
                s.id === "draft" || s.id === "todo"
                  ? (title) => addTask(s.id as "draft" | "todo", title)
                  : undefined
              }
              addPlaceholder={s.id === "draft" ? "+ Add a draft" : "+ Add a task"}
            />
          ))}
        </div>
        {/* The dragged card is drawn in an overlay so it floats above every column
            instead of being clipped by the scrolling list it came from. */}
        <DragOverlay dropAnimation={null}>
          {draggingTask && (
            <CardBody
              task={draggingTask}
              agents={agents}
              className="rotate-2 cursor-grabbing border-zinc-300 shadow-xl"
            />
          )}
        </DragOverlay>
      </DndContext>
      {openTask && (
        <TaskModal
          task={openTask}
          agents={agents}
          onAgentsChanged={loadAgents}
          onClose={() => setOpenTaskId(null)}
          onDeleted={(id) => {
            setTasks((prev) => prev.filter((t) => t.id !== id));
            setOpenTaskId(null);
          }}
          onError={setError}
        />
      )}
      {showAccess && (
        <AccessPanel
          boardId={boardId}
          agents={agents}
          onAgentsChanged={loadAgents}
          onClose={() => setShowAccess(false)}
        />
      )}
    </div>
  );
}

function Column({
  status,
  label,
  tasks,
  agents,
  onOpen,
  onAdd,
  addPlaceholder,
}: {
  status: TaskStatus;
  label: string;
  tasks: Task[];
  agents: Record<string, Agent>;
  onOpen: (id: string) => void;
  onAdd?: (title: string) => void;
  addPlaceholder?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const [title, setTitle] = useState("");

  return (
    <section
      ref={setNodeRef}
      className={`flex w-72 shrink-0 flex-col rounded-xl p-3 ${isOver ? "bg-zinc-200" : "bg-zinc-100"}`}
    >
      <h2 className="mb-3 flex items-center justify-between px-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">
        {label}
        <span className="font-normal">{tasks.length}</span>
      </h2>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
        {tasks.map((t) => (
          <Card key={t.id} task={t} agents={agents} onOpen={onOpen} />
        ))}
      </div>
      {onAdd && (
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) onAdd(title.trim());
            setTitle("");
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={addPlaceholder}
            className="w-full rounded-md bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-zinc-400 focus:bg-white"
          />
        </form>
      )}
    </section>
  );
}

function Card({
  task,
  agents,
  onOpen,
}: {
  task: Task;
  agents: Record<string, Agent>;
  onOpen: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: task.id });

  // While dragging, the card itself stays put as a faded placeholder; the moving copy is
  // rendered by the DragOverlay in Board.
  return (
    <button
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={() => onOpen(task.id)}
      className={`rounded-lg text-left ${isDragging ? "opacity-40" : ""}`}
    >
      <CardBody task={task} agents={agents} className="hover:border-zinc-400" />
    </button>
  );
}

function CardBody({
  task,
  agents,
  className = "",
}: {
  task: Task;
  agents: Record<string, Agent>;
  className?: string;
}) {
  const assignee = task.assignee_agent_id ? agents[task.assignee_agent_id] : null;

  return (
    <div className={`rounded-lg border border-zinc-200 bg-white p-3 text-left text-sm shadow-sm ${className}`}>
      <div className="font-medium text-zinc-900">{task.title}</div>
      {task.description && (
        <div className="mt-1 line-clamp-2 text-xs text-zinc-500">{task.description}</div>
      )}
      <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
        {task.assignee_agent_id && (
          <span
            className={`rounded px-1.5 py-0.5 ${
              task.reviewing ? "bg-amber-100 text-amber-800" : "bg-violet-100 text-violet-700"
            }`}
          >
            {task.status === "reviewed" ? "🔀 merging" : task.reviewing ? "🔍 reviewing" : "🤖 working"} ·{" "}
            {agentLabel(assignee)}
          </span>
        )}
        {task.status === "reviewed" && !task.assignee_agent_id && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">✅ ready to merge</span>
        )}
        {!task.assignee_agent_id && task.implemented_by_agent_id && task.status !== "done" && (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">
            built by {agentLabel(agents[task.implemented_by_agent_id])}
          </span>
        )}
        {task.branch && (
          <code className="truncate rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">{task.branch}</code>
        )}
      </div>
    </div>
  );
}
