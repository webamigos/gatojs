export const DEFAULT_NEXT_PATH = "/dashboard";

const MAX_NEXT_PATH_LENGTH = 512;
const LOCAL_ORIGIN = "http://localhost";
const DELETE_CODE = 0x7f;
const FIRST_PRINTABLE_CODE = 0x20;

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < FIRST_PRINTABLE_CODE || code === DELETE_CODE;
  });
}

function staysOnLocalOrigin(value: string): boolean {
  try {
    return new URL(value, LOCAL_ORIGIN).origin === LOCAL_ORIGIN;
  } catch {
    return false;
  }
}

export function safeNextPath(
  value: unknown,
  fallback: string = DEFAULT_NEXT_PATH,
): string {
  if (typeof value !== "string" || value.length > MAX_NEXT_PATH_LENGTH) {
    return fallback;
  }
  const startsWithSingleSlash =
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.startsWith("/\\");
  if (
    !startsWithSingleSlash ||
    value.includes("\\") ||
    hasControlCharacter(value) ||
    !staysOnLocalOrigin(value)
  ) {
    return fallback;
  }
  return value;
}
