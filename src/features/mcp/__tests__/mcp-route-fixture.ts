import { expect, vi } from "vitest";
import { seedWorld, type World } from "./consent-world-fixture";
import { seenCalls } from "./mcp-probe-fixture";

export const CHALLENGE_WITHOUT_TOKEN =
  'Bearer resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"';
export const CHALLENGE_OF_A_BAD_TOKEN =
  'Bearer error="invalid_token", resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp", scope="mcp:read"';

type Method = "POST" | "GET" | "DELETE" | "OPTIONS";
export type McpRoute = Record<Method, (request: Request) => Promise<Response>>;

export interface CallOptions {
  token?: string;
  address?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
  signal?: AbortSignal;
}

export const PROBE_CALL = {
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: {
    name: "probe",
    arguments: {},
    _meta: {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    },
  },
};
const PROBE_CALL_HEADERS = {
  "mcp-protocol-version": "2026-07-28",
  "mcp-method": "tools/call",
  "mcp-name": "probe",
};

export function oldClientCall(id: number) {
  return {
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "probe", arguments: {} },
  };
}

export const loadRoute = (): Promise<McpRoute> => import("@/app/api/mcp/route");

let usedAddresses = 0;

// WHY: refused calls are counted for each address, so every call gets one of its own.
function freshAddress(): string {
  usedAddresses += 1;
  return `10.9.${Math.floor(usedAddresses / 250)}.${(usedAddresses % 250) + 1}`;
}

export function requestTo(
  method: Method,
  { token, address, url, headers = {}, body, signal }: CallOptions = {},
): Request {
  const sent = new Headers({
    host: "localhost:3000",
    accept: "application/json, text/event-stream",
    "x-forwarded-for": address ?? freshAddress(),
    ...(method === "POST"
      ? { "content-type": "application/json", ...PROBE_CALL_HEADERS }
      : {}),
    ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    ...headers,
  });
  return new Request(url ?? "http://localhost:3000/api/mcp", {
    method,
    headers: sent,
    signal,
    ...(method === "POST"
      ? { body: body ?? JSON.stringify(PROBE_CALL), duplex: "half" }
      : {}),
  } as RequestInit);
}

export async function callMcp(options: CallOptions = {}): Promise<Response> {
  return (await loadRoute()).POST(requestTo("POST", options));
}

export async function expectForbidden(response: Response): Promise<void> {
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ error: "forbidden" });
  expect(response.headers.has("www-authenticate")).toBe(false);
  expect(response.headers.get("cache-control")).toBe("no-store");
}

export async function expectUnauthorized(
  response: Response,
  challenge: string,
): Promise<void> {
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toBe(challenge);
  expect(await response.json()).toEqual({ error: "unauthorized" });
  expect(response.headers.get("cache-control")).toBe("no-store");
}

// WHY: the reset purges the job queues, which needs Redis. The calls after it are counted in this
// process, so a fake clock moves the window of a limit.
export async function seedWorldOfTheEndpoint(): Promise<World> {
  vi.unstubAllEnvs();
  const world = await seedWorld({ keepSigningKey: true });
  vi.stubEnv("REDIS_URL", "");
  seenCalls.length = 0;
  return world;
}
