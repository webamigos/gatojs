import { allowedOrigins, appOrigin } from "./endpoint-settings";

const READABLE_HEADERS = "WWW-Authenticate, Retry-After, X-Correlation-Id";
const SENT_HEADERS =
  "Authorization, Content-Type, DPoP, MCP-Protocol-Version, Mcp-Method, Mcp-Name";

export function comesFromAllowedOrigin({ headers }: Request): boolean {
  const origin = headers.get("origin");
  return (
    origin === null ||
    origin === appOrigin() ||
    allowedOrigins().includes(origin)
  );
}

// WHY: only the Host header counts. A caller can write X-Forwarded-Host itself.
export function isSentToThisApp({ headers }: Request): boolean {
  return headers.get("host")?.toLowerCase() === new URL(appOrigin()).host;
}

export function corsHeaders({ headers }: Request): Record<string, string> {
  const sent = headers.get("origin");
  const origin = allowedOrigins().find((allowed) => allowed === sent);
  if (origin === undefined) {
    return {};
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Expose-Headers": READABLE_HEADERS,
    Vary: "Origin",
  };
}

export function preflightHeaders(request: Request): Record<string, string> {
  const cors = corsHeaders(request);
  return Object.keys(cors).length === 0
    ? {}
    : {
        ...cors,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": SENT_HEADERS,
      };
}
