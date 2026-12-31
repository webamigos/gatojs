import type { Flag } from "./define-flag";

export function flagLabel(
  { key, label }: Pick<Flag, "key" | "label">,
  locale: string,
  defaultLocale: string,
): string {
  return label[locale] ?? label[defaultLocale] ?? key;
}
