import { APIError } from "better-auth/api";

const CREATE_USER_PATH = "/admin/create-user";

function passwordOf(body: unknown): unknown {
  return typeof body === "object" && body !== null && "password" in body
    ? body.password
    : undefined;
}

export function assertCreatedUserPasswordLength(input: {
  path: string;
  body: unknown;
  minLength: number;
}): void {
  const password = passwordOf(input.body);
  if (
    input.path === CREATE_USER_PATH &&
    typeof password === "string" &&
    password.length < input.minLength
  ) {
    throw new APIError("BAD_REQUEST", {
      code: "PASSWORD_TOO_SHORT",
      message: `The password must have at least ${input.minLength} characters`,
    });
  }
}
