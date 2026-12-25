import { env, type CoreEnv } from "@/env";
import type { McpEnv } from "../env";
import { mcpOriginOf } from "./mcp-origin";

export function appOrigin(): string {
  const origin = mcpOriginOf(env.APP_URL);
  if (origin === null) {
    throw new Error("APP_URL is not an origin the mcp module can use");
  }
  return origin;
}

export function allowedOrigins(): readonly string[] {
  return (env as CoreEnv & McpEnv).MCP_ALLOWED_ORIGINS;
}

export function callsPerMinute(): number {
  return (env as CoreEnv & McpEnv).MCP_RATE_LIMIT_PER_MINUTE;
}
