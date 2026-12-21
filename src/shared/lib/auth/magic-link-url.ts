import { defaultLocale, type Locale } from "@/i18n/config";

export const MAGIC_LINK_LANDING_PATH = "/magic-link";

export function localizedPath(locale: Locale, path: string): string {
  if (locale === defaultLocale) {
    return path;
  }
  const prefix = `/${locale}`;
  if (path === prefix || path.startsWith(`${prefix}/`)) {
    return path;
  }
  return `${prefix}${path}`;
}

export function magicLinkLandingUrl(input: {
  appUrl: string;
  locale: Locale;
  token: string;
  next: string;
}): string {
  const url = new URL(
    localizedPath(input.locale, MAGIC_LINK_LANDING_PATH),
    input.appUrl,
  );
  url.searchParams.set("token", input.token);
  url.searchParams.set("next", input.next);
  return url.toString();
}
