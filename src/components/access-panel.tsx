"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { agentLabel, shortId, type Agent } from "@/lib/kanban";
import { Modal } from "./modal";
import { useMyAgents, type MyAgent } from "./use-my-agents";

export function AccessPanel({
  boardId,
  agents,
  onAgentsChanged,
  onClose,
}: {
  boardId: string;
  agents: Record<string, Agent>;
  onAgentsChanged: () => void;
  onClose: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [members, setMembers] = useState<{ user_id: string; email: string; role: string }[]>([]);
  const [boardGrants, setBoardGrants] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const { myAgents, reloadMyAgents } = useMyAgents();

  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    Promise.all([
      supabase.rpc("board_member_list", { p_board_id: boardId }),
      supabase.from("board_agents").select("client_id").eq("board_id", boardId),
    ]).then(([{ data: m }, { data: g }]) => {
      setMembers(m ?? []);
      setBoardGrants((g ?? []).map((x) => x.client_id));
    });
  }, [supabase, boardId, version]);

  async function addMember(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const { error } = await supabase.rpc("add_board_member", { p_board_id: boardId, p_email: email });
    if (error) return setError(error.message);
    setEmail("");
    load();
  }

  async function toggleBoardGrant(clientId: string, on: boolean) {
    setError("");
    const { error } = on
      ? await supabase.from("board_agents").insert({ board_id: boardId, client_id: clientId })
      : await supabase.from("board_agents").delete().eq("board_id", boardId).eq("client_id", clientId);
    if (error) return setError(error.message);
    load();
    onAgentsChanged();
  }

  async function rename(clientId: string, nickname: string) {
    setError("");
    const { error } = await supabase.rpc("rename_agent", {
      p_client_id: clientId,
      p_nickname: nickname,
    });
    if (error) return setError(error.message);
    onAgentsChanged();
  }

  async function disconnect(agent: MyAgent, label: string) {
    if (
      !confirm(
        `Disconnect “${label}”?\n\nIt loses access right away, and the board and task access you gave it is removed. ` +
          `Its past comments and changes stay. To use it again you'll need to reconnect and approve it.`,
      )
    )
      return;
    setError("");
    const { error } = await supabase.auth.oauth.revokeGrant({ clientId: agent.clientId });
    if (error) return setError(error.message);
    // Remove the access this user handed out to it (on every board, not just this one).
    const { data: claims } = await supabase.auth.getClaims();
    const me = claims?.claims.sub;
    if (me) {
      await Promise.all([
        supabase.from("board_agents").delete().eq("client_id", agent.clientId).eq("granted_by", me),
        supabase.from("task_agents").delete().eq("client_id", agent.clientId).eq("granted_by", me),
      ]);
    }
    reloadMyAgents();
    load();
    onAgentsChanged();
  }

  const mcpUrl = typeof window === "undefined" ? "" : `${window.location.origin}/api/mcp`;
  const otherAgents = boardGrants.filter((id) => !myAgents?.some((a) => a.clientId === id));

  return (
    <Modal onClose={onClose}>
      <h2 className="text-lg font-semibold">People &amp; agents</h2>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      <h3 className="mt-5 text-sm font-semibold">People on this board</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {members.map((m) => (
          <li key={m.user_id}>
            {m.email} <span className="text-xs text-zinc-400">{m.role}</span>
          </li>
        ))}
      </ul>
      <form onSubmit={addMember} className="mt-2 flex gap-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="teammate@example.com (must have signed in once)"
          className="flex-1 rounded-md border border-zinc-300 px-3 py-1.5 text-sm outline-none focus:border-zinc-500"
        />
        <button className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm">Add</button>
      </form>

      <h3 className="mt-6 text-sm font-semibold">Your connected agents</h3>
      <p className="mt-0.5 text-xs text-zinc-500">
        Tick an agent to give it access to this whole board.
      </p>
      <ul className="mt-2 divide-y divide-zinc-100 text-sm">
        {myAgents === null && <li className="py-2 text-zinc-500">Loading…</li>}
        {myAgents?.length === 0 && (
          <li className="py-2 text-zinc-500">You haven&apos;t connected any agents yet.</li>
        )}
        {myAgents?.map((a) => (
          <AgentRow
            key={a.clientId}
            agent={a}
            directory={agents[a.clientId]}
            hasBoardAccess={boardGrants.includes(a.clientId)}
            onToggle={(on) => toggleBoardGrant(a.clientId, on)}
            onRename={(nickname) => rename(a.clientId, nickname)}
            onDisconnect={(label) => disconnect(a, label)}
          />
        ))}
      </ul>

      {otherAgents.length > 0 && (
        <>
          <h3 className="mt-5 text-sm font-semibold">Other members&apos; agents on this board</h3>
          <ul className="mt-2 space-y-1 text-sm text-zinc-600">
            {otherAgents.map((id) => (
              <li key={id}>
                🤖 {agents[id] ? agentLabel(agents[id]) : "agent"}{" "}
                <code className="text-xs text-zinc-400">{shortId(id)}</code>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-6 rounded-md bg-zinc-50 p-3 text-xs text-zinc-600">
        <p className="font-medium text-zinc-800">Connect an agent</p>
        <p className="mt-1">
          Add this MCP server to your agent, approve it in the browser, then tick it above:
        </p>
        <code className="mt-2 block break-all rounded bg-white p-2 text-zinc-800">{mcpUrl}</code>
        <p className="mt-2">
          Claude Code: <code>claude mcp add --transport http pool {mcpUrl}</code>
        </p>
      </div>
    </Modal>
  );
}

function AgentRow({
  agent,
  directory,
  hasBoardAccess,
  onToggle,
  onRename,
  onDisconnect,
}: {
  agent: MyAgent;
  directory: Agent | undefined;
  hasBoardAccess: boolean;
  onToggle: (on: boolean) => void;
  onRename: (nickname: string) => void;
  onDisconnect: (label: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const nickname = directory?.nickname ?? null;
  const label = nickname || agent.name;

  return (
    <li className="flex items-start gap-3 py-2">
      <input
        type="checkbox"
        className="mt-1"
        checked={hasBoardAccess}
        onChange={(e) => onToggle(e.target.checked)}
        aria-label={`Give ${label} access to this board`}
      />
      <div className="min-w-0 flex-1">
        {editing ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onRename(draft);
              setEditing(false);
            }}
          >
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={agent.name}
              maxLength={80}
              className="flex-1 rounded-md border border-zinc-300 px-2 py-0.5 text-sm outline-none focus:border-zinc-500"
            />
            <button className="text-xs font-medium">Save</button>
            <button type="button" className="text-xs text-zinc-500" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="font-medium">🤖 {label}</div>
        )}
        <div className="mt-0.5 text-xs text-zinc-500">
          {nickname && <>{agent.name} · </>}
          <code title={agent.clientId}>{shortId(agent.clientId)}</code> · approved{" "}
          {new Date(agent.grantedAt).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </div>
      </div>
      {!editing && (
        <div className="flex shrink-0 gap-3 text-xs">
          <button
            className="text-zinc-500 hover:text-zinc-900"
            onClick={() => {
              setDraft(nickname ?? "");
              setEditing(true);
            }}
          >
            Rename
          </button>
          <button className="text-red-600 hover:underline" onClick={() => onDisconnect(label)}>
            Disconnect
          </button>
        </div>
      )}
    </li>
  );
}
