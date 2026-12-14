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
