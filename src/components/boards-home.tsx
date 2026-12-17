"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Board } from "@/lib/kanban";
import { Header } from "./header";

export function BoardsHome() {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();

  useEffect(() => {
    createClient()
      .from("boards")
      .select("*")
      .order("created_at")
      .then(({ data, error }) => {
        if (error) setError(error.message);
        setBoards(data ?? []);
      });
  }, []);

  async function createBoard(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { data, error } = await createClient()
      .from("boards")
      .insert({ name: name.trim() })
      .select()
      .single();
    if (error) return setError(error.message);
    router.push(`/boards/${data.id}`);
  }

  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-2xl p-6">
        <h1 className="text-lg font-semibold">Your boards</h1>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        <ul className="mt-4 space-y-2">
          {boards === null && <li className="text-sm text-zinc-500">Loading…</li>}
          {boards?.length === 0 && (
            <li className="text-sm text-zinc-500">No boards yet. Create one below.</li>
          )}
          {boards?.map((b) => (
            <li key={b.id}>
              <Link
                href={`/boards/${b.id}`}
                className="block rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm font-medium hover:border-zinc-400"
              >
                {b.name}
              </Link>
            </li>
          ))}
        </ul>
        <form onSubmit={createBoard} className="mt-6 flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New board name"
            className="flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500"
          />
          <button className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white">
            Create
          </button>
        </form>
      </main>
    </>
  );
}
