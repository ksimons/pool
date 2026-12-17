import { Suspense } from "react";
import { Board } from "@/components/board";

export default function BoardPage({ params }: PageProps<"/boards/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-zinc-500">Loading…</p>}>
      <BoardLoader params={params} />
    </Suspense>
  );
}

async function BoardLoader({ params }: { params: PageProps<"/boards/[id]">["params"] }) {
  const { id } = await params;
  return <Board boardId={id} />;
}
