// RFC 9728 metadata at the well-known path (/.well-known/oauth-protected-resource/api/mcp,
// rewritten here in next.config.ts) for MCP clients that probe it instead of following
// the WWW-Authenticate header from /api/mcp.
import { fromSupabaseUrl } from "@supabase/server";
import { resourceMetadataResponse } from "@supabase/server/oauth-protected-resource";

export function GET(req: Request) {
  return resourceMetadataResponse(req, {
    resource: new URL(req.url).origin + "/api/mcp",
    authorizationServers: [fromSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL!)],
  });
}
