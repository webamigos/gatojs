const PAGES_KEY = Symbol.for("gatojs.devtools.requestPages");
const MAX_TRACKED_REQUESTS = 200;

const NO_REQUEST = Object.freeze({});

type PageKey = string | typeof NO_REQUEST;

type PagesHolder = { [PAGES_KEY]?: Map<PageKey, string | null> };

const holder = globalThis as PagesHolder;

function pages(): Map<PageKey, string | null> {
  holder[PAGES_KEY] ??= new Map();
  return holder[PAGES_KEY];
}

function stringAttribute(
  attributes: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = attributes[key];
  return typeof value === "string" ? value : undefined;
}

function withoutQuery(target: string | undefined): string | undefined {
  return target?.split("?")[0];
}

function pathOfSpanName(spanName: string): string | undefined {
  const separator = spanName.indexOf(" ");
  if (separator === -1) {
    return undefined;
  }
  const target = spanName.slice(separator + 1);
  return target.startsWith("/") ? withoutQuery(target) : undefined;
}

export function pageOfRootSpan(
  attributes: Record<string, unknown>,
  spanName: string,
): string | null {
  return (
    stringAttribute(attributes, "url.path") ??
    withoutQuery(stringAttribute(attributes, "http.target")) ??
    stringAttribute(attributes, "next.route") ??
    pathOfSpanName(spanName) ??
    null
  );
}

export function rememberRequestPage(
  requestId: string,
  page: string | null,
): void {
  const tracked = pages();
  tracked.set(requestId, page);
  if (tracked.size > MAX_TRACKED_REQUESTS) {
    const oldest = tracked.keys().next().value as string;
    tracked.delete(oldest);
  }
}

export function forgetRequestPage(requestId: string): void {
  pages().delete(requestId);
}

export function pageOfRequest(requestId: string | null): string | null {
  return pages().get(requestId ?? NO_REQUEST) ?? null;
}
