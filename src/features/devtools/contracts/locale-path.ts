import { locales } from "@/i18n/config";

export function withoutLocale(path: string): string {
  const [, first] = path.split("/");
  return (locales as readonly (string | undefined)[]).includes(first)
    ? path.slice(`/${first}`.length) || "/"
    : path || "/";
}
