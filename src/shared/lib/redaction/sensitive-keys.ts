export const SENSITIVE_KEY_FRAGMENTS = [
  "password",
  "secret",
  "token",
  "apikey",
  "authorization",
  "cookie",
  "session",
  "privatekey",
  "hashedkey",
] as const;

const SHORT_SECRET_FRAGMENTS = ["pass", "pwd", "credential"] as const;

const KEY_WORD_BOUNDARY = /[_-]|(?<=[a-z\d])(?=[A-Z])/;

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, "");
}

function endsWithKeyWord(key: string): boolean {
  const words = key.split(KEY_WORD_BOUNDARY);
  return words.length > 1 && words[words.length - 1].toLowerCase() === "key";
}

export function isSensitiveKey(
  key: string,
  extraKeys?: readonly string[],
): boolean {
  const normalized = normalizeKey(key);
  const contains = (fragment: string) => normalized.includes(fragment);
  return (
    SENSITIVE_KEY_FRAGMENTS.some(contains) ||
    SHORT_SECRET_FRAGMENTS.some(contains) ||
    endsWithKeyWord(key) ||
    (extraKeys?.some((extraKey) => contains(normalizeKey(extraKey))) ?? false)
  );
}

export const NON_SECRET_KEY_NAMES = ["purposekey"] as const;

export const ONE_TIME_ID_KEY_NAMES = ["invitationid", "invitationids"] as const;

export const TWO_FACTOR_KEY_NAMES = ["totpuri", "backupcodes"] as const;

function endsWithIdWord(key: string): boolean {
  const words = key.split(KEY_WORD_BOUNDARY);
  const last = words[words.length - 1].toLowerCase();
  return last === "id" || last === "ids";
}

const ALWAYS_REDACTED_KEY_NAMES: readonly string[] = [
  ...ONE_TIME_ID_KEY_NAMES,
  ...TWO_FACTOR_KEY_NAMES,
];

export function isRedactedKey(
  key: string,
  extraKeys?: readonly string[],
): boolean {
  const normalized = normalizeKey(key);
  if (ALWAYS_REDACTED_KEY_NAMES.includes(normalized)) {
    return true;
  }
  if (
    extraKeys?.some((extraKey) => normalized.includes(normalizeKey(extraKey)))
  ) {
    return true;
  }
  if (
    endsWithIdWord(key) ||
    (NON_SECRET_KEY_NAMES as readonly string[]).includes(normalized)
  ) {
    return false;
  }
  return isSensitiveKey(key);
}
