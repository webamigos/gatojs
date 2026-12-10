import { headers } from "next/headers";
import { getCollector } from "./instance";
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

function pageOf(requestHeaders: Headers): string | null {
  const nextUrl = requestHeaders.get("next-url");
  if (nextUrl) {
    return nextUrl;
  }
  const referer = requestHeaders.get("referer");
  return referer && URL.canParse(referer) ? new URL(referer).pathname : null;
}

export async function attribute(): Promise<Attribution> {
  const requestHeaders = await readHeaders();
  return {
    session: openSessionOf(requestHeaders),
    page: pageOf(requestHeaders),
    requestId: requestIdResolver(),
  };
}

export async function bindRequestToSession(): Promise<void> {
  const requestHeaders = await readHeaders();
  getCollector().bindRequest(
    requestIdResolver(),
    openSessionOf(requestHeaders),
  );
}
