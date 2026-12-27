export const LOCALE_CODE = /^[a-z]{2,3}(-([A-Z]{2}|[0-9]{3}))?$/;

const LOOSE_LOCALE_CODE = /^[a-z]{2,3}([-_]([a-z]{2}|[0-9]{3}))?$/i;

const GENERIC_HINT = 'use a language code like "en" or "pt-BR"';

function canonicalLocale(code: string): string | undefined {
  if (!LOOSE_LOCALE_CODE.test(code)) {
    return undefined;
  }
  return Intl.getCanonicalLocales(code.replaceAll("_", "-").toLowerCase())[0];
}

function isValidLocaleCode(code: string): boolean {
  return LOCALE_CODE.test(code) && code !== "und";
}

export function localeCodeProblem(code: string): string | null {
  const canonical = canonicalLocale(code);
  if (canonical === code && isValidLocaleCode(code)) {
    return null;
  }
  const hint =
    canonical && isValidLocaleCode(canonical)
      ? `use "${canonical}"`
      : GENERIC_HINT;
  return `invalid locale "${code}": ${hint}`;
}

export function localesProblem(codes: readonly string[]): string | null {
  const problems = codes
    .map(localeCodeProblem)
    .filter((problem): problem is string => problem !== null);
  if (codes.length === 0) {
    problems.push("locales must not be empty");
  }
  if (new Set(codes).size !== codes.length) {
    problems.push("locales must not contain duplicates");
  }
  return problems.length === 0 ? null : problems.join("; ");
}

export function defaultLocaleProblem(
  defaultLocale: string,
  locales: readonly string[],
): string | null {
  return locales.includes(defaultLocale)
    ? null
    : `default locale "${defaultLocale}" is not in locales: ${locales.join(", ")}`;
}

export function untranslatedLocalesNote(
  locales: readonly string[],
  shipped: readonly string[],
): string | null {
  const untranslated = locales.filter((locale) => !shipped.includes(locale));
  return shipped.length === 0 || untranslated.length === 0
    ? null
    : `These languages start as English copies: ${untranslated.join(", ")}. Translate src/app/messages/<code>.json and src/features/*/i18n/<code>.json.`;
}

export function listOf(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}
