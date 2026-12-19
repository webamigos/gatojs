import { USER_NAME_MAX_LENGTH, userImageSchema } from "./user-profile-rules";

const CONTROL_CHARACTERS = /\p{Cc}/gu;

function cleanName(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .replace(CONTROL_CHARACTERS, "")
    .trim()
    .slice(0, USER_NAME_MAX_LENGTH)
    .trimEnd();
}

function localPart(email: string): string {
  return email.split("@")[0] ?? "";
}

function safeImage(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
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
    cleanName(localPart(input.email)) ||
    cleanName(input.email);
  return { name, image: safeImage(input.image) };
}
