const CORE_PROFILE_FIELDS: readonly string[] = ["image", "name"];

export interface PasswordChangedPayload {
  userId: string;
  method: "change" | "reset";
  otherSessionsRevoked: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function writtenUserFields(
  body: unknown,
  acceptedFields: ReadonlySet<string>,
): string[] {
  if (!isPlainObject(body)) {
    return [];
  }
  return Object.keys(body)
    .filter(
      (key) =>
        body[key] !== undefined &&
        (CORE_PROFILE_FIELDS.includes(key) || acceptedFields.has(key)),
    )
    .sort();
}

export function passwordChangedPayload(input: {
  userId: string;
  method: "change" | "reset";
  body: unknown;
}): PasswordChangedPayload {
  const otherSessionsRevoked =
    input.method === "reset" ||
    (isPlainObject(input.body) && input.body.revokeOtherSessions === true);
  return {
    userId: input.userId,
    method: input.method,
    otherSessionsRevoked,
  };
}

interface UserInputField {
  input?: boolean;
}

export interface UserInputOptions {
  user?: { additionalFields?: Record<string, UserInputField> };
  plugins?: readonly {
    schema?: { user?: { fields?: Record<string, UserInputField> } };
  }[];
}

// WHY: mirrors better-auth's `parseUserInput` on /update-user: only additional and plugin user
// fields with `input !== false` are written; core columns other than name and image never are.
export function acceptedUserInputFields(
  options: UserInputOptions,
): ReadonlySet<string> {
  const fields: Record<string, UserInputField> = {
    ...options.user?.additionalFields,
  };
  for (const plugin of options.plugins ?? []) {
    Object.assign(fields, plugin.schema?.user?.fields);
  }
  return new Set(
    Object.entries(fields)
      .filter(([, field]) => field.input !== false)
      .map(([key]) => key),
  );
}
