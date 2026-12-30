import {
  type MessagePlural,
  messagePlaceholders,
  messagePlurals,
} from "../../../src/i18n/message-format";
import {
  leafEntries,
  messageDirectories,
  messageFile,
  readMessagesByLocale,
} from "./i18n-keys";
import { unique } from "./repo-files";

const COPIED_LOCALE = "en";
const LARGEST_CHECKED_NUMBER = 200;
const PLURAL_FORMS: readonly Intl.LDMLPluralRule[] = [
  "zero",
  "one",
  "two",
  "few",
  "many",
  "other",
];

type Texts = ReadonlyMap<string, string>;

interface LocaleTexts {
  locale: string;
  texts: Texts;
}

function textsOf(messages: unknown): Texts {
  return new Map(
    leafEntries(messages).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function byKey([first]: [string, string], [second]: [string, string]): number {
  return first < second ? -1 : 1;
}

function pluralFormsOf(
  locale: string,
  type: Intl.PluralRuleType,
): Intl.LDMLPluralRule[] {
  const rules = new Intl.PluralRules(locale, { type });
  const used = new Set(
    Array.from({ length: LARGEST_CHECKED_NUMBER + 1 }, (_, number) =>
      rules.select(number),
    ),
  );
  return PLURAL_FORMS.filter((form) => used.has(form));
}

function pluralFindings(locale: string, plural: MessagePlural): string[] {
  const missing = pluralFormsOf(locale, plural.type).filter(
    (form) => !plural.cases.includes(form),
  );
  return missing.length === 0
    ? []
    : [`{${plural.argument}} has no plural form ${missing.join(", ")}`];
}

function placeholdersIn({ texts }: LocaleTexts, key: string): string[] {
  const text = texts.get(key);
  return text === undefined ? [] : (messagePlaceholders(text) ?? []);
}

function missingPlaceholderFindings(
  own: readonly string[],
  key: string,
  compared: readonly LocaleTexts[],
): string[] {
  const ownerOf = new Map<string, string>();
  for (const other of compared) {
    for (const placeholder of placeholdersIn(other, key)) {
      if (!ownerOf.has(placeholder)) {
        ownerOf.set(placeholder, other.locale);
      }
    }
  }
  return [...ownerOf]
    .filter(([placeholder]) => !own.includes(placeholder))
    .map(
      ([placeholder, owner]) => `${placeholder} is missing, ${owner} has it`,
    );
}

function isEnglishCopy(
  locale: string,
  text: string,
  englishText: string | undefined,
): boolean {
  return locale !== COPIED_LOCALE && text === englishText;
}

function textFindings(
  locale: string,
  key: string,
  text: string,
  compared: readonly LocaleTexts[],
  english: Texts,
): string[] {
  const placeholders = messagePlaceholders(text);
  const plurals = messagePlurals(text);
  if (placeholders === null || plurals === null) {
    return ["not a valid ICU message"];
  }
  const checkedPlurals = isEnglishCopy(locale, text, english.get(key))
    ? []
    : plurals;
  return [
    ...missingPlaceholderFindings(placeholders, key, compared),
    ...checkedPlurals.flatMap((plural) => pluralFindings(locale, plural)),
  ];
}

function checkDirectory(
  root: string,
  directory: string,
  locales: readonly string[],
): string[] {
  const byLocale = readMessagesByLocale(
    root,
    directory,
    unique([...locales, COPIED_LOCALE]),
  );
  const compared = locales
    .filter((locale) => Object.hasOwn(byLocale, locale))
    .map((locale) => ({ locale, texts: textsOf(byLocale[locale]) }));
  const english = textsOf(byLocale[COPIED_LOCALE]);
  return compared.flatMap(({ locale, texts }) =>
    [...texts]
      .sort(byKey)
      .flatMap(([key, text]) =>
        textFindings(locale, key, text, compared, english).map(
          (finding) => `${messageFile(directory, locale)}: ${key}: ${finding}`,
        ),
      ),
  );
}

export function checkI18nMessages(
  root: string,
  locales: readonly string[],
): string[] {
  return messageDirectories(root).flatMap((directory) =>
    checkDirectory(root, directory, locales),
  );
}
