import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { authPlugins } from "@/features/mcp/auth";

const MODELS = [
  "user",
  "session",
  "account",
  "verification",
  "jwks",
  "oauthClient",
  "oauthResource",
  "oauthClientResource",
  "oauthClientAssertion",
  "oauthAccessToken",
  "oauthRefreshToken",
  "oauthConsent",
];

type Row = Record<string, unknown>;

export const tables: Record<string, Row[]> = Object.fromEntries(
  MODELS.map((model) => [model, []]),
);

export const auth = betterAuth({
  database: memoryAdapter(tables),
  secret: "memory-auth-secret-".padEnd(48, "x"),
  baseURL: "http://localhost:3000",
  logger: { disabled: true },
  rateLimit: { enabled: false },
  emailAndPassword: { enabled: true },
  plugins: [...authPlugins],
});
