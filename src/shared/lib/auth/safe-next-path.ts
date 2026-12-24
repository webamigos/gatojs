import { locales, type Locale } from "@/i18n/config";
import { homePath } from "@/shared/lib/app/home-path";

const MAX_NEXT_PATH_LENGTH = 512;
const DELETE_CODE = 0x7f;
const FIRST_PRINTABLE_CODE = 0x20;

export interface NextDestination {
  path: string;
  locale?: Locale;
}

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < FIRST_PRINTABLE_CODE || code === DELETE_CODE;
  });
}

function splitLocalePrefix(path: string): NextDestination {
  const firstSegment = path
    .slice(1)
    .replace(/[/?#][^]*/, "")
    .toLowerCase();
  const locale = locales.find(
    (candidate) => candidate.toLowerCase() === firstSegment,
  );
  return locale === undefined
    ? { path }
    : { path: path.slice(locale.length + 1), locale };
}

function startsWithSingleSlash(value: string): boolean {
  if (!value.startsWith("/") || value.startsWith("//")) {
    return false;
  }
  const { path, locale } = splitLocalePrefix(value);
  return (
    locale === undefined || !path.startsWith("/") || startsWithSingleSlash(path)
  );
}

export function safeNextPath(
  value: unknown,
  fallback: string = homePath(),
): string {
  if (typeof value !== "string" || value.length > MAX_NEXT_PATH_LENGTH) {
    return fallback;
  }
  if (
    !startsWithSingleSlash(value) ||
    value.includes("\\") ||
    hasControlCharacter(value)
  ) {
    return fallback;
  }
  return value;
}

export function nextDestination(
  value: unknown,
  fallback: string = homePath(),
): NextDestination {
  const { path, locale } = splitLocalePrefix(safeNextPath(value, fallback));
  if (locale === undefined) {
    return { path };
  }
  if (path === "" || path === "/") {
    return { path: fallback, locale };
  }
  return { path: path.startsWith("/") ? path : `/${path}`, locale };
}

export function localizedNextPath(
  value: unknown,
  pagePrefix: string,
  fallback?: string,
): string {
  const { path, locale } = nextDestination(value, fallback);
  return `${locale === undefined ? pagePrefix : `/${locale}`}${path}`;
}

export function withNextParam(address: string, value: unknown): string {
  const next = safeNextPath(value, "");
  if (next === "") {
    return address;
  }
  const separator = address.includes("?") ? "&" : "?";
  return `${address}${separator}${new URLSearchParams({ next })}`;
}
