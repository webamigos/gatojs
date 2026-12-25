import type { ConnectRefusal } from "../contracts/connect.types";

const REFUSAL_KEYS = {
  impersonating: "errors.connect-impersonating",
  expired: "errors.connect-expired",
  "not-allowed": "errors.connect-not-allowed",
  "no-organization": "no-organization",
} as const satisfies Record<ConnectRefusal, string>;

export function connectRefusalKey<R extends ConnectRefusal>(refusal: R) {
  return REFUSAL_KEYS[refusal];
}

export interface ConnectError {
  status?: number;
  code?: string;
  error?: unknown;
}

export function connectErrorKey({ status, code, error }: ConnectError): string {
  if (error === "invalid_signature" || code === "MCP_CONNECT_EXPIRED") {
    return "mcp.errors.connect-expired";
  }
  if (code === "IMPERSONATION_BLOCKED") {
    return "mcp.errors.connect-impersonating";
  }
  if (status === 401) {
    return "core.errors.session-expired";
  }
  return status === 403
    ? "mcp.errors.connect-not-allowed"
    : "errors.connection";
}
