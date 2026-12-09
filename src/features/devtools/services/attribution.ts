import { headers } from "next/headers";
import { getCollector } from "./instance";
import type { Attribution } from "./sink";

export const DEVTOOLS_COOKIE = "gato_devtools";

let requestIdResolver: () => string | null = () => null;

export function setRequestIdResolver(resolver: () => string | null): void {
  requestIdResolver = resolver;
}

async function readHeaders(): Promise<Headers> {
  try {
    return await headers();
  } catch {
    return new Headers();
  }
}

function cookieValue(cookieHeader: string, name: string): string {
  const cookie = cookieHeader
    .split(";")
    .filter((part) => part.includes("="))
    .map((part) => part.split("="))
    .find(([key]) => key.trim() === name);
  return String(cookie?.slice(1).toString().trim());
}

function openSessionOf(requestHeaders: Headers): string | null {
  const value = cookieValue(
    String(requestHeaders.get("cookie")),
    DEVTOOLS_COOKIE,
  );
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
