import type { PostalAddress } from "../contracts/person.types";
import { countryName } from "../country-options";

export function addressText(
  { street, postalCode, city, country }: PostalAddress,
  locale: string,
): string | null {
  const town = [postalCode, city].filter(Boolean).join(" ");
  const lines = [street, town, country && countryName(country, locale)];
  return lines.filter(Boolean).join("\n") || null;
}
