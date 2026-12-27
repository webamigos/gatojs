import { headers } from "next/headers";
import { getCollector } from "./instance";
import { rememberRequestAction } from "./request-actions";
import { pageOfRequest } from "./request-pages";
import type { Attribution } from "./sink";

export const DEVTOOLS_COOKIE = "gato_devtools";

const RESOLVER_KEY = Symbol.for("gatojs.devtools.requestIdResolver");

type RequestIdResolver = () => string | null;
type ResolverHolder = { [RESOLVER_KEY]?: RequestIdResolver };

const holder = globalThis as ResolverHolder;

export function setRequestIdResolver(resolver: RequestIdResolver): void {
  holder[RESOLVER_KEY] = resolver;
}

function requestIdResolver(): string | null {
  return holder[RESOLVER_KEY]?.() ?? null;
}

async function readHeaders(): Promise<Headers> {
  try {
    return await headers();
  } catch {
    return new Headers();
  }
}

function cookieValue(cookieHeader: string, name: string): string {
  const pair = cookieHeader
    .split(";")
    .map((part) => /([^=]*)=(.*)/y.exec(part))
    .find((match) => match?.[1].trim() === name);
  // WHY: a missing cookie becomes "undefined"; a random hex session id never equals it.
  return String(pair?.[2].trim());
}

function openSessionOf(requestHeaders: Headers): string | null {
  // WHY: a missing header becomes "null", which holds no gato_devtools pair.
  const cookieHeader = String(requestHeaders.get("cookie"));
  const value = cookieValue(cookieHeader, DEVTOOLS_COOKIE);
  return getCollector().hasSession(value) ? value : null;
}

export async function attribute(): Promise<Attribution> {
  const requestHeaders = await readHeaders();
  const requestId = requestIdResolver();
  rememberRequestAction(requestId, requestHeaders);
  return {
    session: openSessionOf(requestHeaders),
    page: pageOfRequest(requestId),
    requestId,
  };
}

export async function bindRequestToSession(): Promise<void> {
  const requestHeaders = await readHeaders();
  const requestId = requestIdResolver();
  rememberRequestAction(requestId, requestHeaders);
  getCollector().bindRequest(requestId, openSessionOf(requestHeaders));
}
