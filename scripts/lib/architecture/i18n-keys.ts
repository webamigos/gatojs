import fs from "node:fs";
import path from "node:path";
import { readRepoFile } from "./repo-files";

export interface MissingKey {
  locale: string;
  key: string;
}

const SHARED_MESSAGES_DIRECTORY = "src/app/messages";
const FEATURES_DIRECTORY = "src/features";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function leafEntries(
  messages: unknown,
  prefix = "",
): [key: string, value: unknown][] {
  if (!isPlainObject(messages)) {
    return [[prefix, messages]];
  }
  return Object.entries(messages).flatMap(([key, value]) =>
    leafEntries(value, prefix ? `${prefix}.${key}` : key),
  );
}

function leafKeys(messages: unknown): string[] {
  return leafEntries(messages).map(([key]) => key);
}

export function findMissingKeys(
  byLocale: Record<string, unknown>,
): MissingKey[] {
  const keysByLocale = Object.entries(byLocale).map(
    ([locale, messages]) => [locale, new Set(leafKeys(messages))] as const,
  );
  const allKeys = new Set(keysByLocale.flatMap(([, keys]) => [...keys]));
  return keysByLocale.flatMap(([locale, keys]) =>
    [...allKeys]
      .filter((key) => !keys.has(key))
      .sort()
      .map((key) => ({ locale, key })),
  );
}

export function messageDirectories(root: string): string[] {
  const featuresPath = path.join(root, FEATURES_DIRECTORY);
  const featureDirectories = fs.existsSync(featuresPath)
    ? fs
        .readdirSync(featuresPath)
        .sort()
        .map((feature) => `${FEATURES_DIRECTORY}/${feature}/i18n`)
    : [];
  return [SHARED_MESSAGES_DIRECTORY, ...featureDirectories].filter(
    (directory) => fs.existsSync(path.join(root, directory)),
  );
}

export function messageFile(directory: string, locale: string): string {
  return `${directory}/${locale}.json`;
}

export function readMessagesByLocale(
  root: string,
  directory: string,
  locales: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(
    locales
      .map((locale) => [locale, messageFile(directory, locale)] as const)
      .filter(([, file]) => fs.existsSync(path.join(root, file)))
      .map(([locale, file]) => [
        locale,
        JSON.parse(readRepoFile(root, file)) as unknown,
      ]),
  );
}

function checkDirectory(
  root: string,
  directory: string,
  locales: readonly string[],
): string[] {
  const byLocale = readMessagesByLocale(root, directory, locales);
  const missingFiles = locales
    .filter((locale) => !Object.hasOwn(byLocale, locale))
    .map((locale) => `${messageFile(directory, locale)}: file missing`);
  const missingKeys = findMissingKeys(byLocale).map(
    ({ locale, key }) => `${messageFile(directory, locale)}: ${key}`,
  );
  return [...missingFiles, ...missingKeys];
}

export function checkI18nKeys(
  root: string,
  locales: readonly string[],
): string[] {
  return messageDirectories(root).flatMap((directory) =>
    checkDirectory(root, directory, locales),
  );
}
