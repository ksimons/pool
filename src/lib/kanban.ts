import type { Database } from "./database.types";

export type TaskStatus = Database["public"]["Enums"]["task_status"];
export type Task = Database["public"]["Tables"]["tasks"]["Row"];
export type Comment = Database["public"]["Tables"]["task_comments"]["Row"];
export type Agent = Database["public"]["Tables"]["agents"]["Row"];
export type Board = Database["public"]["Tables"]["boards"]["Row"];

export const STATUSES: { id: TaskStatus; label: string }[] = [
  { id: "draft", label: "Draft" },
  { id: "todo", label: "To Do" },
  { id: "in_progress", label: "In Progress" },
  { id: "auto_review", label: "Automatic Review" },
  { id: "manual_review", label: "Manual Review" },
  { id: "reviewed", label: "Reviewed" },
  { id: "done", label: "Done" },
];

export const STATUS_IDS = STATUSES.map((s) => s.id) as [TaskStatus, ...TaskStatus[]];

export function statusLabel(status: TaskStatus) {
  return STATUSES.find((s) => s.id === status)?.label ?? status;
}

export function agentLabel(agent: Pick<Agent, "name" | "nickname"> | undefined | null) {
  if (!agent) return "agent";
  return agent.nickname || agent.name;
}

export function shortId(clientId: string) {
  return clientId.slice(0, 8);
}
