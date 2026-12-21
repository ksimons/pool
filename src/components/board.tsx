"use client";

import { AttachmentField } from "./attachments";
import { withUploads } from "@/lib/attachments";
import { AutoGrowTextarea } from "./auto-grow-textarea";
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
import { STATUSES, agentLabel, statusLabel, type Agent, type Board as BoardRow, type Task, type TaskStatus } from "@/lib/kanban";
import { Header } from "./header";
import { Modal } from "./modal";
import { TaskModal } from "./task-modal";
import { AccessPanel } from "./access-panel";

export function Board({ boardId }: { boardId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [board, setBoard] = useState<BoardRow | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [agents, setAgents] = useState<Record<string, Agent>>({});
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus | null>(null);
  const [showAccess, setShowAccess] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const [deletedId, setDeletedId] = useState<string | null>(null);
  const hideUndo = useCallback(() => setDeletedId(null), []);
  const agentsRef = useRef(agents);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);

  const loadAgents = useCallback(async () => {
    const { data } = await supabase.from("agents").select("*");
    setAgents(Object.fromEntries((data ?? []).map((a) => [a.client_id, a])));
  }, [supabase]);

  // Newest updated_at seen from the server; catch-up after a reconnect starts from here.
  const lastSeen = useRef<number | null>(null);
  const applyRows = useCallback((rows: Task[]) => {
    for (const row of rows) {
      const t = Date.parse(row.updated_at);
      if (Number.isFinite(t)) lastSeen.current = Math.max(lastSeen.current ?? 0, t);
    }
    setTasks((prev) => mergeTasks(prev, rows));
  }, []);

  // Loads the board's tasks the first time, and afterwards only what changed since the newest
  // change we saw. Realtime doesn't replay events missed while the socket was down, so this
  // runs every time the channel (re)joins. Deletes are updates (deleted_at), so they show up too.
  const syncTasks = useCallback(async () => {
    let q = supabase.from("tasks").select("*").eq("board_id", boardId);
    q =
      lastSeen.current === null
        ? q.is("deleted_at", null)
        : // A minute of overlap covers writes from transactions that committed late.
          q.gte("updated_at", new Date(lastSeen.current - 60_000).toISOString());
    const { data, error } = await q;
    if (error) setError(error.message);
    else applyRows(data);
  }, [supabase, boardId, applyRows]);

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
      .from("agents")
      .select("*")
      .then(({ data }) => setAgents(Object.fromEntries((data ?? []).map((a) => [a.client_id, a]))));
  }, [supabase, boardId]);

  // Live updates from anyone (people or agents) changing tasks on this board.
  useEffect(() => {
    let cancelled = false;
    syncTasks(); // load now, even if the socket is slow to connect
    const channel = supabase.channel(`board:${boardId}`);
    channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "tasks", filter: `board_id=eq.${boardId}` },
      (payload) => {
        // Tasks are soft-deleted, so a delete arrives as an UPDATE with deleted_at set.
        if (payload.eventType === "DELETE") return;
        const row = payload.new as Task;
        applyRows([row]);
        const agentIds = [row.updated_by_agent_id, row.assignee_agent_id, row.created_by_agent_id];
        if (agentIds.some((id) => id && !agentsRef.current[id])) loadAgents();
      },
    );
    supabase.realtime.setAuth().then(() => {
      if (cancelled) return;
      channel.subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        // First join loads the board; every rejoin fetches what we missed.
        if (status === "SUBSCRIBED") syncTasks();
      });
    });
    // A laptop waking up or a network coming back may not drop the socket visibly.
    const onWake = () => {
      if (document.visibilityState === "visible") syncTasks();
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
      supabase.removeChannel(channel);
    };
  }, [supabase, boardId, loadAgents, applyRows, syncTasks]);

  const byStatus = useMemo(() => {
    const groups = Object.fromEntries(STATUSES.map((s) => [s.id, [] as Task[]])) as Record<
      TaskStatus,
      Task[]
    >;
    for (const t of [...tasks].sort((a, b) => a.position - b.position)) {
      if (!t.deleted_at) groups[t.status].push(t);
    }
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

  async function addTask(status: TaskStatus, title: string, description: string, files: File[]) {
    const position = (byStatus[status].at(-1)?.position ?? 0) + 1;
    try {
      if (files.length) {
        const id = crypto.randomUUID();
        const task = await withUploads(supabase, { board_id: boardId, id }, files, (refs) =>
          supabase.rpc("create_task_with_files", {
            p_id: id, p_board_id: boardId, p_title: title, p_description: description,
            p_status: status, p_position: position, p_files: refs,
          }),
        );
        applyRows([task]);
      } else {
        const { data, error } = await supabase
          .from("tasks")
          .insert({ board_id: boardId, status, title, description, position })
          .select()
          .single();
        if (error) return error.message;
        applyRows([data]);
      }
    } catch (error) {
      return error instanceof Error ? error.message : "Unable to attach files.";
    }
    return null;
  }

  const openTask = tasks.find((t) => t.id === openTaskId && !t.deleted_at) ?? null;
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
              onAdd={addTask}
              onNew={setNewTaskStatus}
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
      {newTaskStatus && (
        <NewTaskForm
          initialStatus={newTaskStatus}
          onAdd={addTask}
          onClose={() => setNewTaskStatus(null)}
        />
      )}
      {openTask && (
        <TaskModal
          task={openTask}
          agents={agents}
          onAgentsChanged={loadAgents}
          onClose={() => setOpenTaskId(null)}
          onDeleted={(id) => {
            setOpenTaskId(null);
            setDeletedId(id);
          }}
          onError={setError}
        />
      )}
      {deletedId && (
        <UndoDelete
          key={deletedId}
          onUndo={async () => {
            setDeletedId(null);
            const { error } = await supabase.from("tasks").update({ deleted_at: null }).eq("id", deletedId);
            if (error) setError(error.message);
          }}
          onDone={hideUndo}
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

// Merges rows from the server into local state, keeping whichever copy of each task is newer.
// Deleted tasks stay in state (hidden), so a late, older copy can't bring one back.
function mergeTasks(prev: Task[], rows: Task[]) {
  const byId = new Map(prev.map((t) => [t.id, t]));
  for (const row of rows) {
    const current = byId.get(row.id);
    if (current && Date.parse(current.updated_at) > Date.parse(row.updated_at)) continue;
    byId.set(row.id, row);
  }
  return [...byId.values()];
}

function UndoDelete({ onUndo, onDone }: { onUndo: () => void; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 8000);
    return () => clearTimeout(timer);
  }, [onDone]);
  return (
    <div className="fixed bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-lg bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg">
      Task deleted.
      <button onClick={onUndo} className="font-medium text-emerald-300 hover:underline">
        Undo
      </button>
    </div>
  );
}

type AddTask = (status: TaskStatus, title: string, description: string, files: File[]) => Promise<string | null>;

function Column({
  status,
  label,
  tasks,
  agents,
  onOpen,
  onAdd,
  onNew,
}: {
  status: TaskStatus;
  label: string;
  tasks: Task[];
  agents: Record<string, Agent>;
  onOpen: (id: string) => void;
  onAdd: AddTask;
  onNew: (status: TaskStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section
      ref={setNodeRef}
      className={`flex w-72 shrink-0 flex-col rounded-xl p-3 ${isOver ? "bg-zinc-200" : "bg-zinc-100"}`}
    >
      <div className="mb-2 flex items-center gap-1 px-1 text-xs text-zinc-500">
        <h2 className="font-semibold uppercase tracking-wide">{label}</h2>
        <button
          type="button"
          aria-label={`Create task in ${label}`}
          aria-haspopup="dialog"
          onClick={() => onNew(status)}
          className="grid size-6 place-items-center rounded-md hover:bg-zinc-200 hover:text-zinc-900 focus-visible:outline-2"
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
            <path d="M8 2.5v11M2.5 8h11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
        <span className="ml-auto">{tasks.length}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
        {tasks.map((t) => (
          <Card key={t.id} task={t} agents={agents} onOpen={onOpen} />
        ))}
      </div>
      <NewTaskForm initialStatus={status} onAdd={onAdd} />
    </section>
  );
}

function NewTaskForm({
  initialStatus,
  onAdd,
  onClose,
}: {
  initialStatus: TaskStatus;
  onAdd: AddTask;
  onClose?: () => void;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !title.trim()) return;
    setSaving(true);
    setError(null);
    const message = await onAdd(status, title.trim(), description, files);
    setSaving(false);
    if (message) return setError(message);
    setTitle("");
    onClose?.();
  }

  const failure = error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>;

  if (!onClose) {
    return (
      <form className="mt-2" onSubmit={submit}>
        <AutoGrowTextarea
          singleLine
          aria-label={`Quick add to ${statusLabel(status)}`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          readOnly={saving}
          maxLength={500}
          placeholder={status === "draft" ? "+ Add a draft" : "+ Add a task"}
          className="w-full rounded-md border border-zinc-300 bg-white/40 px-2 py-1.5 text-sm outline-none transition placeholder:text-zinc-500 focus:border-zinc-500 focus:bg-white focus:shadow-sm focus:ring-2 focus:ring-zinc-300"
        />
        {failure}
      </form>
    );
  }

  function close() {
    if (!saving) onClose?.();
  }

  return (
    <Modal onClose={close} wide>
      <form role="dialog" aria-modal="true" aria-label="New task" onSubmit={submit}>
        <fieldset disabled={saving}>
          <div className="flex items-center gap-3">
            <input
              autoFocus
              required
              aria-label="Task title"
              placeholder="Task title"
              maxLength={500}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-w-0 flex-1 rounded-md px-1 py-1 text-lg font-semibold outline-none focus:bg-zinc-50"
            />
            <button type="button" onClick={close} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
              ✕
            </button>
          </div>
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="mt-3 rounded-md border border-zinc-300 px-2 py-1 text-sm"
          >
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <div className="mt-4">
            <AttachmentField label="description" files={files} onFiles={setFiles} busy={saving}>
              <textarea
                aria-label="Description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add a description…"
                rows={5}
                className="block w-full bg-transparent p-1 text-sm outline-none"
              />
            </AttachmentField>
          </div>
          {failure}
          <div className="mt-4 flex justify-end gap-3 text-sm">
            <button type="button" onClick={close} className="px-3 py-2 text-zinc-600 hover:text-zinc-900">
              Cancel
            </button>
            <button
              disabled={!title.trim()}
              className="rounded-md bg-zinc-900 px-4 py-2 font-medium text-white disabled:opacity-50"
            >
              {saving ? "Creating…" : "Create task"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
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
