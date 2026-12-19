import { USER_NAME_MAX_LENGTH, userImageSchema } from "./user-profile-rules";

// WHY: the zero-width joiners stay: Persian names and emoji sequences need them.
const CONTROL_OR_FORMAT_CHARACTERS = /(?![‌‍])[\p{Cc}\p{Cf}]/gu;

function cleanName(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .replace(CONTROL_OR_FORMAT_CHARACTERS, "")
    .trim()
    .slice(0, USER_NAME_MAX_LENGTH)
    .trimEnd();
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
