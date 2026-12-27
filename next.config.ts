import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Keep the repository's hand-written AGENTS.md unchanged on dev startup.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
