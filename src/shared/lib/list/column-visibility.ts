import { z } from "zod";

export type ColumnVisibility = Record<string, boolean>;

const COOKIE_PREFIX = "data-table-columns-";
const ONE_YEAR_S = 31_536_000;

const columnVisibilitySchema = z.record(z.string(), z.boolean());

export function columnVisibilityCookie(
  storageKey: string,
  visibility: ColumnVisibility,
): string {
  const name = `${COOKIE_PREFIX}${encodeURIComponent(storageKey)}`;
  const value = encodeURIComponent(JSON.stringify(visibility));
  return `${name}=${value}; Path=/; Max-Age=${ONE_YEAR_S}; SameSite=Lax`;
}

export function parseColumnVisibility(
  raw: string | null | undefined,
): ColumnVisibility | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = columnVisibilitySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function storageKeyOf(cookieName: string): string | null {
  if (!cookieName.startsWith(COOKIE_PREFIX)) {
    return null;
  }
  try {
    return decodeURIComponent(cookieName.slice(COOKIE_PREFIX.length)) || null;
  } catch {
    return null;
  }
}

export function readColumnVisibilityCookies(
  cookies: readonly { name: string; value: string }[],
): Record<string, ColumnVisibility> {
  return Object.fromEntries(
    cookies.flatMap(({ name, value }) => {
      const storageKey = storageKeyOf(name);
      const visibility = parseColumnVisibility(value);
      return storageKey !== null && visibility !== null
        ? [[storageKey, visibility]]
        : [];
    }),
  );
}
