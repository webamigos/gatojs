import { keepUntilTestEnds } from "@/test/keep-until-test-ends";
import { getCollector } from "../instance";
import type { EntryInput } from "./collector-helpers";

export const COOKIE_NAME = "gato_devtools";

interface RequestOptions {
  method?: string;
  host?: string | null;
  origin?: string;
  secFetchSite?: string;
  forwardedFor?: string;
  cookie?: string;
  lastEventId?: string;
  signal?: AbortSignal;
  baseUrl?: string;
}

export function devtoolsRequest(
  path: string,
  options: RequestOptions = {},
): Request {
  const headers = new Headers();
  const host = options.host === undefined ? "localhost:3000" : options.host;
  if (host !== null) {
    headers.set("host", host);
  }
  if (options.origin !== undefined) {
    headers.set("origin", options.origin);
  }
  if (options.secFetchSite !== undefined) {
    headers.set("sec-fetch-site", options.secFetchSite);
  }
  if (options.forwardedFor !== undefined) {
    headers.set("x-forwarded-for", options.forwardedFor);
  }
  if (options.cookie !== undefined) {
    headers.set("cookie", `${COOKIE_NAME}=${options.cookie}`);
  }
  if (options.lastEventId !== undefined) {
    headers.set("last-event-id", options.lastEventId);
  }
  const base = options.baseUrl ?? "http://localhost:3000";
  return keepUntilTestEnds(
    new Request(`${base}/api/gato/devtools/${path}`, {
      method: options.method ?? "GET",
      headers,
      signal: options.signal,
    }),
  );
}

export function stubDevelopment(
  stub: (name: string, value: string | undefined) => void,
): void {
  stub("NODE_ENV", "development");
  stub("TARGET_ENV", "local");
  stub("GATO_DEVTOOLS", undefined);
  stub("APP_URL", "http://localhost:3000");
}

export function addEntry(
  session: string | null,
  data: unknown = { n: 1 },
): number {
  const collector = getCollector();
  const seq = collector.reserve();
  const input: EntryInput = {
    session,
    requestId: null,
    page: null,
    kind: "command",
    module: null,
    durationMs: null,
    data,
  };
  collector.insert(seq, input);
  return seq;
}

export interface ServerEvent {
  id: string | null;
  event: string | null;
  data: string | null;
}

export function parseServerEvents(text: string): ServerEvent[] {
  return text
    .split("\n\n")
    .filter((block) => block.trim() !== "")
    .map((block) => {
      const lines = block.split("\n");
      const field = (name: string): string | null => {
        const line = lines.find((candidate) =>
          candidate.startsWith(`${name}: `),
        );
        return line === undefined ? null : line.slice(name.length + 2);
      };
      return { id: field("id"), event: field("event"), data: field("data") };
    });
}

export function setCookieOf(response: Response): string {
  return String(response.headers.get("set-cookie"));
}

export function sessionIdFrom(response: Response): string {
  const match = /gato_devtools=([^;]*)/.exec(setCookieOf(response));
  return match ? match[1] : "";
}

export function corsHeaderNames(response: Response): string[] {
  return [...response.headers.keys()].filter((name) =>
    name.toLowerCase().startsWith("access-control-"),
  );
}
