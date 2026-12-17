"use client";

import { useEffect, useState } from "react";
import type { OAuthAuthorizationDetails } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

// Supabase Auth sends agents (MCP clients) here to ask the signed-in user for consent.
export default function ConsentPage() {
  const [details, setDetails] = useState<OAuthAuthorizationDetails | null>(
    null,
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get(
      "authorization_id",
    );
    const request = id
      ? createClient().auth.oauth.getAuthorizationDetails(id)
      : Promise.resolve({
          data: null,
          error: new Error("Missing authorization_id."),
        });
    request.then(({ data, error }) => {
      if (error) return setError(error.message);
      if (data && "redirect_url" in data && !("authorization_id" in data)) {
        window.location.href = data.redirect_url; // already approved earlier
        return;
      }
      setDetails(data as OAuthAuthorizationDetails);
    });
  }, []);

  async function decide(approve: boolean) {
    if (!details) return;
    setBusy(true);
    const oauth = createClient().auth.oauth;
    const { data, error } = approve
      ? await oauth.approveAuthorization(details.authorization_id, {
          skipBrowserRedirect: true,
        })
      : await oauth.denyAuthorization(details.authorization_id, {
          skipBrowserRedirect: true,
        });
    if (error || !data) {
      setError(error?.message ?? "Something went wrong.");
      setBusy(false);
      return;
    }
    window.location.href = data.redirect_url;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 p-6">
      <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
        {error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : !details ? (
          <p className="text-sm text-zinc-500">Loading…</p>
        ) : (
          <>
            <h1 className="text-lg font-semibold text-zinc-900">
              Connect agent “{details.client.name || "Unnamed agent"}”?
            </h1>
            <p className="mt-3 text-sm text-zinc-600">
              It will act as <strong>{details.user.email}</strong>, but can only
              see and change boards and tasks you grant it afterwards in Pool.
            </p>
            <dl className="mt-4 space-y-1 text-xs text-zinc-500">
              <div>
                <dt className="inline font-medium">Redirects to: </dt>
                <dd className="inline break-all">{details.redirect_uri}</dd>
              </div>
              {details.scope && (
                <div>
                  <dt className="inline font-medium">Scopes: </dt>
                  <dd className="inline">{details.scope}</dd>
                </div>
              )}
            </dl>
            <div className="mt-6 flex gap-3">
              <button
                onClick={() => decide(true)}
                disabled={busy}
                className="flex-1 rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
              >
                Approve
              </button>
              <button
                onClick={() => decide(false)}
                disabled={busy}
                className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 disabled:opacity-50"
              >
                Deny
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
