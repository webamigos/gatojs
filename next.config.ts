import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { withDevtoolsStripped } from "./src/features/devtools/build/strip-client";
import projectNextConfig from "./src/gato.next";
import { applyProjectNextConfig } from "./src/shared/lib/next-config/apply-project-next-config";
import { securityHeaders } from "./src/shared/lib/security-headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ["bullmq", "ioredis"],
  transpilePackages: ["@gatojs/env", "@gatojs/observability"],
  // WHY: next dev prints the whole path, and the token in it opens the object.
  logging: { incomingRequests: { ignore: [/\/api\/storage\/links\//] } },
  typescript: { tsconfigPath: "tsconfig.app.json" },
  async headers() {
    return [{ source: "/(.*)", headers: [...securityHeaders] }];
  },
};

export default function config(phase: string): NextConfig {
  const base = withNextIntl(nextConfig);
  const wrapped =
    phase === PHASE_PRODUCTION_BUILD
      ? withDevtoolsStripped(base, process.cwd())
      : base;
  return applyProjectNextConfig(wrapped, projectNextConfig, phase);
}
