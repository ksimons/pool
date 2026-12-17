import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // MCP clients may look for protected-resource metadata at the RFC 9728 well-known path.
  async rewrites() {
    return [
      {
        source: "/.well-known/oauth-protected-resource/api/mcp",
        destination: "/api/oauth-protected-resource",
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Keep the Next.js dev tools badge out of the way of the board UI.
  devIndicators: {
    position: "bottom-right",
  },
};

export default nextConfig;
