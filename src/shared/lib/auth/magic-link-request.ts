const MAX_SIGNUP_NAME_LENGTH = 100;

export function magicLinkSignupName(email: string): string {
  const atIndex = email.indexOf("@");
  const localPart = atIndex < 0 ? email : email.slice(0, atIndex);
  return localPart.trim().slice(0, MAX_SIGNUP_NAME_LENGTH);
}

export function withMagicLinkSignupName(
  body: unknown,
): { body: Record<string, unknown> } | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const fields = body as Record<string, unknown>;
  if (typeof fields.email !== "string") {
    return null;
  }
  return { body: { ...fields, name: magicLinkSignupName(fields.email) } };
}
