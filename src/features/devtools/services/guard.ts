import { isLoopbackRequest } from "./loopback";
import { isDevtoolsEnabled } from "./enabled";
import { getCollector } from "./instance";

export const DEVTOOLS_COOKIE_NAME = "gato_devtools";

const NO_STORE = { "cache-control": "no-store" };
const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
const SAFE_METHODS = ["GET", "HEAD"];

export interface GuardPass<Session> {
  ok: true;
  sessionId: Session;
  loopback: boolean;
}

export interface GuardRefusal {
  ok: false;
  response: Response;
}

export function devtoolsNotFound(): Response {
  return new Response("Not Found", { status: 404, headers: NO_STORE });
}

export function devtoolsNoStore(status: number, body?: unknown): Response {
  if (body === undefined) {
    return new Response(null, { status, headers: NO_STORE });
  }
  return Response.json(body, { status, headers: NO_STORE });
}

function hostnameOf(host: string): string {
  return host.replace(/:\d{1,5}$/, "").toLowerCase();
}

function appUrlHostname(): string | null {
  const configured = String(process.env.APP_URL);
  return URL.canParse(configured) ? new URL(configured).hostname : null;
}

function isAllowedHost(host: string): boolean {
  return LOOPBACK_HOST.test(host) || hostnameOf(host) === appUrlHostname();
}

function isSameHostOrigin(origin: string, host: string): boolean {
  return URL.canParse(origin) && new URL(origin).host === host.toLowerCase();
}

function passesBrowserChecks(request: Request, host: string): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return false;
  }
  const origin = request.headers.get("origin");
  if (SAFE_METHODS.includes(request.method) || origin === null) {
    return true;
  }
  return isSameHostOrigin(origin, host);
}

export function readDevtoolsCookie(headers: Headers): string | null {
  const cookies = (headers.get("cookie") ?? "").split(";");
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (
      separator !== -1 &&
      cookie.slice(0, separator).trim() === DEVTOOLS_COOKIE_NAME
    ) {
      return cookie.slice(separator + 1).trim();
    }
  }
  return null;
}

export async function guardDevtoolsRequest(
  request: Request,
  options: { requireSession: true },
): Promise<GuardPass<string> | GuardRefusal>;
export async function guardDevtoolsRequest(
  request: Request,
  options: { requireSession: boolean },
): Promise<GuardPass<string | null> | GuardRefusal>;
export async function guardDevtoolsRequest(
  request: Request,
  options: { requireSession: boolean },
): Promise<GuardPass<string | null> | GuardRefusal> {
  const host = String(request.headers.get("host"));
  if (
    !isDevtoolsEnabled() ||
    !isAllowedHost(host) ||
    !passesBrowserChecks(request, host)
  ) {
    return { ok: false, response: devtoolsNotFound() };
  }
  const cookie = readDevtoolsCookie(request.headers);
  const sessionId =
    cookie !== null && getCollector().hasSession(cookie) ? cookie : null;
  if (options.requireSession && sessionId === null) {
    return { ok: false, response: devtoolsNoStore(401) };
  }
  return {
    ok: true,
    sessionId,
    loopback: isLoopbackRequest(request.headers),
  };
}
