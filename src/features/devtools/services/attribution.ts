import { headers } from "next/headers";
import { getCollector } from "./instance";
import type { Attribution } from "./sink";

export const DEVTOOLS_COOKIE = "gato_devtools";

const NO_ATTRIBUTION: Attribution = {
  session: null,
  page: null,
  requestId: null,
};

let requestIdResolver: () => string | null = () => null;

export function setRequestIdResolver(resolver: () => string | null): void {
  requestIdResolver = resolver;
}

async function readHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch {
    return null;
  }
}

function cookieValue(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator !== -1 && part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function openSessionOf(requestHeaders: Headers): string | null {
  const value = cookieValue(
    requestHeaders.get("cookie") ?? "",
    DEVTOOLS_COOKIE,
  );
  return value !== null && getCollector().hasSession(value) ? value : null;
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
  if (!requestHeaders) {
    return NO_ATTRIBUTION;
  }
  return {
    session: openSessionOf(requestHeaders),
    page: pageOf(requestHeaders),
    requestId: requestIdResolver(),
  };
}

export async function bindRequestToSession(): Promise<void> {
  const requestHeaders = await readHeaders();
  const requestId = requestIdResolver();
  const session = requestHeaders ? openSessionOf(requestHeaders) : null;
  if (session !== null && requestId !== null) {
    getCollector().bindRequest(requestId, session);
  }
}
