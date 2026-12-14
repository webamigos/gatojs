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

export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_]/g, "");
}

export function isSensitiveKey(
  key: string,
  extraKeys?: readonly string[],
): boolean {
  const normalized = normalizeKey(key);
  const contains = (fragment: string) => normalized.includes(fragment);
  return (
    SENSITIVE_KEY_FRAGMENTS.some(contains) ||
    (extraKeys?.some((extraKey) => contains(normalizeKey(extraKey))) ?? false)
  );
}
