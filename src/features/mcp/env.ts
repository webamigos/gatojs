import { boundedInteger } from "@gatojs/env";
import { z } from "zod";
import { mcpOriginOf } from "./services/mcp-origin";

const APP_URL_REFUSED =
  "must be an https origin, or http://localhost, http://127.0.0.1 or http://[::1] with any port, while the mcp module is enabled";
const ORIGINS_REFUSED =
  "must be a comma-separated list of origins, such as https://claude.ai, without wildcards or paths";
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

function isExactWebOrigin(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const { origin, protocol } = new URL(value);
  return (
    origin === value && WEB_PROTOCOLS.has(protocol) && !value.includes("*")
  );
}

export const envSchema = z
  .object({
    // WHY: the core schema reports an APP_URL that is missing or is not a URL.
    APP_URL: z
      .string()
      .refine(
        (value) => !URL.canParse(value) || mcpOriginOf(value) !== null,
        APP_URL_REFUSED,
      )
      .optional(),
    MCP_ALLOWED_ORIGINS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter((origin) => origin !== ""),
      )
      .refine((origins) => origins.every(isExactWebOrigin), ORIGINS_REFUSED),
    MCP_RATE_LIMIT_PER_MINUTE: boundedInteger({
      min: 1,
      max: 100_000,
      fallback: 120,
    }),
  })
  .transform(({ MCP_ALLOWED_ORIGINS, MCP_RATE_LIMIT_PER_MINUTE }) => ({
    MCP_ALLOWED_ORIGINS,
    MCP_RATE_LIMIT_PER_MINUTE,
  }));

export type McpEnv = z.output<typeof envSchema>;
