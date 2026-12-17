"use client";

import { AutoGrowTextarea } from "./auto-grow-textarea";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { STATUSES, agentLabel, shortId, type Agent, type Comment, type Task, type TaskStatus } from "@/lib/kanban";
import { Modal } from "./modal";
import { useMyAgents } from "./use-my-agents";

export function TaskModal({
  task,
  agents,
  onAgentsChanged,
  onClose,
  onDeleted,
  onError,
}: {
  task: Task;
  agents: Record<string, Agent>;
  onAgentsChanged: () => void;
  onClose: () => void;
  onDeleted: (id: string) => void;
  onError: (msg: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  // Drafts are null while not editing, so live changes from others show through.
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [descriptionDraft, setDescriptionDraft] = useState<string | null>(null);
  const title = titleDraft ?? task.title;
  const description = descriptionDraft ?? task.description;
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [taskGrants, setTaskGrants] = useState<string[]>([]);
  const { myAgents } = useMyAgents();
  const inReview = task.status === "manual_review" || task.status === "auto_review";


  useEffect(() => {
    // Loads comments, merging with any that arrived live. Runs again when the channel rejoins,
    // since Realtime doesn't replay what was missed while disconnected.
    const loadComments = () =>
      supabase
        .from("task_comments")
        .select("*")
        .eq("task_id", task.id)
        .order("created_at")
        .then(({ data }) =>
          setComments((prev) => {
            const byId = new Map([...prev, ...(data ?? [])].map((c) => [c.id, c]));
            return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
          }),
        );
    loadComments();
    supabase
      .rpc("board_member_list", { p_board_id: task.board_id })
      .then(({ data }) => setEmails(Object.fromEntries((data ?? []).map((m) => [m.user_id, m.email]))));
    supabase
      .from("task_agents")
      .select("client_id")
      .eq("task_id", task.id)
      .then(({ data }) => setTaskGrants((data ?? []).map((g) => g.client_id)));

    let cancelled = false;
    const channel = supabase.channel(`task:${task.id}`).on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "task_comments", filter: `task_id=eq.${task.id}` },
      (payload) => {
        const row = payload.new as Comment;
        setComments((prev) => (prev.some((c) => c.id === row.id) ? prev : [...prev, row]));
        if (row.author_agent_id) onAgentsChanged();
      },
    );
    let joined = false;
    supabase.realtime.setAuth().then(() => {
      if (cancelled) return;
      channel.subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (joined) loadComments();
        joined = true;
      });
    });
    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [supabase, task.id, task.board_id, onAgentsChanged]);

  async function save(patch: Partial<Pick<Task, "title" | "description" | "status" | "assignee_agent_id">>) {
    const { error } = await supabase.from("tasks").update(patch).eq("id", task.id);
    if (error) onError(error.message);
  }

  // Posts whatever is in the comment box. Returns false if it could not be posted.
  async function postComment() {
    if (!body.trim()) return true;
    const { data, error } = await supabase
      .from("task_comments")
      .insert({ task_id: task.id, board_id: task.board_id, body: body.trim() })
      .select()
      .single();
    if (error) {
      onError(error.message);
      return false;
    }
    setComments((prev) => (prev.some((c) => c.id === data.id) ? prev : [...prev, data]));
    // Keep edits made while the posted comment was in flight.
    setBody((current) => (current === body ? "" : current));
    return true;
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (sending) return;
    setSending(true);
    await postComment();
    setSending(false);
  }

  // Approve or request changes: the comment (if any) goes first, so the verdict never lands
  // without its explanation.
  async function review(status: TaskStatus) {
    if (sending) return;
    setSending(true);
    if (await postComment()) await save({ status });
    setSending(false);
  }

  async function toggleTaskGrant(clientId: string, on: boolean) {
    const { error } = on
      ? await supabase.from("task_agents").insert({ task_id: task.id, board_id: task.board_id, client_id: clientId })
      : await supabase.from("task_agents").delete().eq("task_id", task.id).eq("client_id", clientId);
    if (error) return onError(error.message);
    setTaskGrants((prev) => (on ? [...prev, clientId] : prev.filter((id) => id !== clientId)));
    onAgentsChanged();
  }

  // Soft delete: the server stamps the time, every open board hides it, and the board offers Undo.
  async function remove() {
    const { error } = await supabase
      .from("tasks")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", task.id);
    if (error) return onError(error.message);
    onDeleted(task.id);
  }

  function who(userId: string | null, agentId: string | null) {
    if (agentId) return `🤖 ${agentLabel(agents[agentId])}`;
    return userId ? (emails[userId] ?? "someone") : "someone";
  }

  return (
    <Modal onClose={onClose} wide>
      <div className="flex items-start gap-3">
        <input
          value={title}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (title.trim() && title !== task.title) save({ title: title.trim() });
            setTitleDraft(null);
          }}
          className="flex-1 rounded-md px-1 py-1 text-lg font-semibold outline-none focus:bg-zinc-50"
        />
        <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700" aria-label="Close">
          ✕
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <select
          value={task.status}
          onChange={(e) => save({ status: e.target.value as TaskStatus })}
          className="rounded-md border border-zinc-300 px-2 py-1"
        >
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <span className="text-zinc-500">
          {task.reviewing ? "Reviewer" : "Assignee"}:{" "}
          {task.assignee_agent_id ? (
            <>
              🤖 {agentLabel(agents[task.assignee_agent_id])}{" "}
              <button className="text-xs underline" onClick={() => save({ assignee_agent_id: null })}>
                unassign
              </button>
            </>
          ) : (
            "nobody"
          )}
        </span>
        {(task.implemented_by_agent_id || task.implemented_by_user_id) && (
          <span className="text-zinc-500">
            Built by {who(task.implemented_by_user_id, task.implemented_by_agent_id)}
          </span>
        )}
        {task.branch && (
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700">{task.branch}</code>
        )}
        <span className="ml-auto text-xs text-zinc-400">
          Last change by {who(task.updated_by_user_id, task.updated_by_agent_id)}
        </span>
      </div>

      {inReview && (
        <div className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          {task.status === "manual_review"
            ? "Waiting for your review."
            : "Waiting for an agent's review (you can review it yourself too)."}{" "}
          Approve or request changes below the comments.
        </div>
      )}
      {task.status === "reviewed" && (
        <div className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          {task.assignee_agent_id
            ? `🔀 ${agentLabel(agents[task.assignee_agent_id])} is merging this into main.`
            : "✅ Approved. The next free agent will merge it into main."}
        </div>
      )}

      <textarea
        value={description}
        onChange={(e) => setDescriptionDraft(e.target.value)}
        onBlur={() => {
          if (description !== task.description) save({ description });
          setDescriptionDraft(null);
        }}
        placeholder="Add a description…"
        rows={5}
        className="mt-4 w-full rounded-md border border-zinc-200 p-3 text-sm outline-none focus:border-zinc-400"
      />

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-zinc-600">
          Agents with access to just this task ({taskGrants.length})
        </summary>
        <div className="mt-2 space-y-1 pl-1">
          {taskGrants
            .filter((id) => !myAgents?.some((a) => a.clientId === id))
            .map((id) => (
              <div key={id} className="text-zinc-500">
                🤖 {agents[id] ? agentLabel(agents[id]) : shortId(id)} (approved by another member)
              </div>
            ))}
          {myAgents?.length === 0 && (
            <p className="text-zinc-500">You haven&apos;t connected any agents yet.</p>
          )}
          {myAgents?.map((a) => (
            <label key={a.clientId} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={taskGrants.includes(a.clientId)}
                onChange={(e) => toggleTaskGrant(a.clientId, e.target.checked)}
              />
              🤖 {agents[a.clientId]?.nickname || a.name}{" "}
              <code className="text-xs text-zinc-400">{shortId(a.clientId)}</code>
            </label>
          ))}
        </div>
      </details>

      <h3 className="mt-6 text-sm font-semibold">Comments</h3>
      <ul className="mt-2 space-y-3">
        {comments.map((c) => (
          <li key={c.id} className="rounded-md bg-zinc-50 p-3 text-sm">
            <div className="mb-1 text-xs text-zinc-500">
              {who(c.author_user_id, c.author_agent_id)} · {new Date(c.created_at).toLocaleString()}
            </div>
            <div className="whitespace-pre-wrap">{c.body}</div>
          </li>
        ))}
      </ul>
      <form onSubmit={addComment} className="mt-3">
        <AutoGrowTextarea
          aria-label="Comment"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write a comment…"
          className="w-full rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-500"
        />
        {/* Verdicts on the left, plain comment on the right. Approve and Request changes
            also post whatever is in the comment box. */}
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          {inReview && (
            <>
              <button
                type="button"
                disabled={sending}
                onClick={() => review("reviewed")}
                className="rounded-md bg-emerald-600 px-4 py-2 font-medium text-white disabled:opacity-50"
              >
                Approve
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => review("todo")}
                className="rounded-md border border-zinc-300 bg-white px-4 py-2 font-medium disabled:opacity-50"
              >
                Request changes
              </button>
            </>
          )}
          <button
            disabled={sending || !body.trim()}
            className="ml-auto rounded-md bg-zinc-900 px-4 py-2 font-medium text-white disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>

      <div className="mt-6 border-t border-zinc-100 pt-4 text-right">
        <button onClick={remove} className="text-xs text-red-600 hover:underline">
          Delete task
        </button>
      </div>
    </Modal>
  );
}
