import {
  USER_NAME_MAX_LENGTH,
  hasVisibleCharacter,
  userImageSchema,
} from "./user-profile-rules";

// WHY: the zero-width joiners stay: Persian names and emoji sequences need them.
const CONTROL_FORMAT_OR_SEPARATOR_CHARACTERS =
  /(?![‌‍])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

function cleanName(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const cleaned = value
    .replace(CONTROL_FORMAT_OR_SEPARATOR_CHARACTERS, "")
    .trim()
    .slice(0, USER_NAME_MAX_LENGTH)
    .trimEnd();
  return hasVisibleCharacter(cleaned) ? cleaned : "";
}

function safeImage(value: unknown): string | null {
  const parsed = userImageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function normalizeProviderProfile(input: {
  name: unknown;
  email: string;
  image: unknown;
}): { name: string; image: string | null } {
  const name =
    cleanName(input.name) ||
    cleanName(input.email.split("@")[0]) ||
    cleanName(input.email);
  return { name, image: safeImage(input.image) };
}
