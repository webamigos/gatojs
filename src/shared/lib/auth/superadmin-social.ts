import type { BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { pathMatches } from "@/features/auth/services/signup-policy";
import { prisma } from "@/shared/lib/prisma";
import { USER_ROLES } from "./roles";

export const SOCIAL_SESSION_PATHS: readonly string[] = [
  "/callback/:id",
  "/sign-in/social",
];

const SOCIAL_SIGN_IN_NOT_ALLOWED = "SOCIAL_SIGN_IN_NOT_ALLOWED";
const SOCIAL_SIGN_IN_NOT_ALLOWED_MESSAGE =
  "This account cannot sign in with a social provider";

type ValidateUserInfo = NonNullable<
  NonNullable<BetterAuthOptions["user"]>["validateUserInfo"]
>;

function isSocialSessionPath(path: string | undefined): boolean {
  return (
    path !== undefined &&
    SOCIAL_SESSION_PATHS.some((pattern) => pathMatches(pattern, path))
  );
}

export async function assertSocialSessionAllowed(input: {
  path: string | undefined;
  userId: string;
  allowSuperadmin: boolean;
}): Promise<void> {
  if (input.allowSuperadmin || !isSocialSessionPath(input.path)) {
    return;
  }
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { role: true },
  });
  if (user.role === USER_ROLES.SUPERADMIN) {
    throw new APIError("FORBIDDEN", {
      code: SOCIAL_SIGN_IN_NOT_ALLOWED,
      message: SOCIAL_SIGN_IN_NOT_ALLOWED_MESSAGE,
    });
  }
}

function roleOf(user: object): unknown {
  return "role" in user ? user.role : undefined;
}

export function validateSocialUserInfo(
  allowSuperadmin: boolean,
): ValidateUserInfo {
  return async ({ user, source }, context) => {
    if (allowSuperadmin || source.action !== "link-account") {
      return undefined;
    }
    const stored =
      typeof user.id === "string"
        ? await context.context.internalAdapter.findUserById(user.id)
        : null;
    if (stored !== null && roleOf(stored) !== USER_ROLES.SUPERADMIN) {
      return undefined;
    }
    return {
      error: SOCIAL_SIGN_IN_NOT_ALLOWED,
      errorDescription: SOCIAL_SIGN_IN_NOT_ALLOWED_MESSAGE,
    };
  };
}
