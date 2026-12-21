import { APIError } from "better-auth/api";

export const PASSWORD_PATHS: readonly string[] = [
  "/sign-in/email",
  "/sign-up/email",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  "/set-password",
  "/send-verification-email",
  "/verify-password",
];

const RESET_TOKEN_PREFIX = "/reset-password/";

function isPasswordPath(path: string): boolean {
  return PASSWORD_PATHS.includes(path) || path.startsWith(RESET_TOKEN_PREFIX);
}

export function assertPasswordPathAllowed(input: {
  path: string;
  request: Request | undefined;
  passwordEnabled: boolean;
}): void {
  if (input.passwordEnabled || input.request === undefined) {
    return;
  }
  if (isPasswordPath(input.path)) {
    throw new APIError("FORBIDDEN", {
      code: "PASSWORD_SIGN_IN_DISABLED",
      message: "Password sign-in is turned off",
    });
  }
}
