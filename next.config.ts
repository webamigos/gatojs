import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { withDevtoolsStripped } from "./src/features/devtools/build/strip-client";
import { securityHeaders } from "./src/shared/lib/security-headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["bullmq", "ioredis"],
  transpilePackages: ["@gatojs/env", "@gatojs/observability"],
  async headers() {
    return [{ source: "/(.*)", headers: [...securityHeaders] }];
  },
};

export default function config(phase: string): NextConfig {
  const base = withNextIntl(nextConfig);
  return phase === PHASE_PRODUCTION_BUILD
    ? withDevtoolsStripped(base, process.cwd())
    : base;
}
