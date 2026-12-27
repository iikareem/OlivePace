import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  async headers() {
    return [{ source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }] }];
  },
  logging: { incomingRequests: { ignore: [/^\/auth\/callback/] } },
  // Keep the repository's hand-written AGENTS.md unchanged on dev startup.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
