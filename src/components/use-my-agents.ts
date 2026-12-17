"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type MyAgent = { clientId: string; name: string; grantedAt: string };

// Agents (OAuth clients) the signed-in user has approved and not disconnected.
export function useMyAgents() {
  const [agents, setAgents] = useState<MyAgent[] | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    createClient()
      .auth.oauth.listGrants()
      .then(({ data }) =>
        setAgents(
          (data ?? []).map((g) => ({
            clientId: g.client.id,
            name: g.client.name || "Unnamed agent",
            grantedAt: g.granted_at,
          })),
        ),
      );
  }, [version]);

  return { myAgents: agents, reloadMyAgents: reload };
}
