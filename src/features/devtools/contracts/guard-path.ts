import { locales } from "@/i18n/config";

const FALLBACK_PATH = "/";

export function pagePathFromReferer(referer: string | null): string {
  if (referer === null) {
    return FALLBACK_PATH;
  }
  let pathname: string;
  try {
    pathname = new URL(referer).pathname;
  } catch {
    return FALLBACK_PATH;
  }
  const segments = pathname.split("/").filter((segment) => segment !== "");
  const [first, ...rest] = segments;
  const withoutLocale = (locales as readonly string[]).includes(first ?? "")
    ? rest
    : segments;
  return `/${withoutLocale.join("/")}`;
}
