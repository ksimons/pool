"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function Header({ children }: { children?: React.ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    createClient()
      .auth.getClaims()
      .then(({ data }) => setEmail((data?.claims.email as string | undefined) ?? null));
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <header className="flex items-center gap-4 border-b border-zinc-200 bg-white px-6 py-3">
      <Link href="/" className="font-semibold text-zinc-900">
        Pool
      </Link>
      <div className="flex flex-1 items-center gap-3 text-sm text-zinc-600">{children}</div>
      {email && <span className="text-xs text-zinc-500">{email}</span>}
      <button onClick={signOut} className="text-xs text-zinc-500 hover:text-zinc-900">
        Sign out
      </button>
    </header>
  );
}
