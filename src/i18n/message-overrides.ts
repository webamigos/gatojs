import { messagePlaceholders } from "./message-format";
import type { GatoMessages, MessageLocale } from "./messages.generated";
import { isProjectLocale } from "./project-locales";

export type MessageOverridesFor<T> = {
  [K in keyof T]?: T[K] extends string ? string : MessageOverridesFor<T[K]>;
};

export type MessageOverrides = {
  [L in MessageLocale]?: MessageOverridesFor<GatoMessages[L]>;
};

export class MessageOverrideError extends Error {
  name = "MessageOverrideError";
}

export function defineMessageOverrides(
  overrides: MessageOverrides,
): MessageOverrides {
  return overrides;
}

type Messages = Record<string, unknown>;

function isPlainObject(value: unknown): value is Messages {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sortedKeys(value: Messages): string[] {
  return Object.keys(value).sort();
}

function placeholderList(tokens: readonly string[]): string {
  return tokens.length === 0 ? "none" : tokens.join(", ");
}

const EMAIL_SUBJECT_PATH = /\.emails\.[^.]+\.subject[^.]*$/;

function messageProblems(
  original: string,
  override: unknown,
  path: string,
): string[] {
  if (typeof override !== "string") {
    return [`${path}: must be a string`];
  }
  if (EMAIL_SUBJECT_PATH.test(path) && /[\r\n]/.test(override)) {
    return [`${path}: line breaks are not allowed in an email subject`];
  }
  const used = messagePlaceholders(override);
  if (used === null) {
    return [`${path}: not a valid ICU message`];
  }
  const allowed = messagePlaceholders(original) ?? [];
  return used
    .filter((token) => !allowed.includes(token))
    .map(
      (token) =>
        `${path}: unknown placeholder ${token}; allowed: ${placeholderList(allowed)}`,
    );
}

function valueProblems(
  original: unknown,
  override: unknown,
  path: string,
): string[] {
  if (typeof original === "string") {
    return messageProblems(original, override, path);
  }
  if (!isPlainObject(original)) {
    return [`${path}: unknown message key`];
  }
  if (!isPlainObject(override)) {
    return [`${path}: must be an object of messages`];
  }
  return branchProblems(original, override, path, []);
}

function branchProblems(
  base: Messages,
  overrides: Messages,
  path: string,
  skippedKeys: readonly string[],
): string[] {
  return sortedKeys(overrides).flatMap((key) => {
    const keyPath = `${path}.${key}`;
    if (Object.hasOwn(base, key)) {
      return valueProblems(base[key], overrides[key], keyPath);
    }
    if (skippedKeys.includes(key)) {
      return [];
    }
    return [`${keyPath}: unknown message key`];
  });
}

export function messageOverrideProblems(input: {
  base: Partial<Record<string, Record<string, unknown>>>;
  overrides: unknown;
  knownNamespaces: readonly string[];
  locales: readonly string[];
}): string[] {
  const { base, overrides, knownNamespaces, locales } = input;
  if (!isPlainObject(overrides)) {
    return ["overrides: must be an object keyed by locale"];
  }
  return sortedKeys(overrides).flatMap((locale) => {
    if (!locales.includes(locale) && !isProjectLocale(locale)) {
      return [`${locale}: unknown locale`];
    }
    const localeOverrides = overrides[locale];
    if (!isPlainObject(localeOverrides)) {
      return [`${locale}: must be an object of messages`];
    }
    return branchProblems(
      base[locale] ?? {},
      localeOverrides,
      locale,
      knownNamespaces,
    );
  });
}

function applyBranch(base: Messages, overrides: Messages): Messages {
  const result: Messages = { ...base };
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(base, key)) {
      continue;
    }
    const original = base[key];
    const override = overrides[key];
    if (typeof original === "string" && typeof override === "string") {
      result[key] = override;
    } else if (isPlainObject(original) && isPlainObject(override)) {
      result[key] = applyBranch(original, override);
    }
  }
  return result;
}

export function applyMessageOverrides(
  base: Record<string, unknown>,
  overrides: Record<string, unknown> | undefined,
): Record<string, unknown> {
  return applyBranch(base, overrides ?? {});
}
