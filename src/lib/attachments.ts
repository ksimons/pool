import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { Task } from "./kanban";

export const ATTACHMENT_BUCKET = "task-attachments";
export const MAX_FILE_BYTES = 6 * 1024 * 1024;
export type Attachment = Database["public"]["Tables"]["task_attachments"]["Row"];
type Parent = Pick<Task, "id" | "board_id">;

export function uploadPath(task: Parent, userId: string, clientId: string | null, id: string) {
  return [task.board_id, task.id, userId, clientId ?? "web", id].join("/");
}

export function fileError(file: File) {
  if (!file.size) return `${file.name} is empty.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name} exceeds the 6 MiB limit.`;
  if (!file.name.trim() || file.name.length > 255) return "Choose a file with a name of 1–255 characters.";
}

// Publish the entire batch together. Storage policies only allow cleanup of
// unlinked uploads, even when the database committed but the response was lost.
export async function withUploads<T>(
  client: SupabaseClient<Database>,
  task: Parent,
  files: File[],
  publish: (refs: { id: string; filename: string }[]) => PromiseLike<{
    data: T | null;
    error: { message: string } | null;
  }>,
): Promise<T> {
  const { data } = await client.auth.getClaims();
  if (!data?.claims.sub) throw new Error("Sign in again to upload files.");
  const bucket = client.storage.from(ATTACHMENT_BUCKET);
  const paths: string[] = [];
  const refs = [];
  try {
    for (const file of files) {
      const problem = fileError(file);
      if (problem) throw new Error(problem);
      const id = crypto.randomUUID();
      const path = uploadPath(task, data.claims.sub, null, id);
      const { error } = await bucket.upload(path, file, { cacheControl: "0" });
      if (error) throw error;
      paths.push(path);
      refs.push({ id, filename: file.name });
    }
    const result = await publish(refs);
    if (result.error || !result.data) throw new Error(result.error?.message ?? "Upload failed.");
    return result.data;
  } catch (error) {
    if (paths.length) await bucket.remove(paths).catch(() => {});
    throw error;
  }
}
