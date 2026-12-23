import type { GenericEndpointContext } from "better-auth";
import { APIError } from "better-auth/api";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  assertFactorUnchanged,
  CHANGE_PASSWORD_PATH,
  sessionEnded,
} from "./password-change-cleanup";
import { TWO_FACTOR_DISABLE_PATH, VERIFY_TOTP_PATH } from "./two-factor-paths";

export const PASSWORD_SIGN_IN_PATH = "/sign-in/email";
export const SECOND_FACTOR_REQUIRED = "SECOND_FACTOR_REQUIRED";
export const SECOND_FACTOR_REQUIRED_MESSAGE =
  "Sign in with your password and a code";

export const SECOND_FACTOR_SESSION_PATHS: readonly string[] = [
  PASSWORD_SIGN_IN_PATH,
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/change-password",
  "/admin/impersonate-user",
];

const SESSION_REPLACING_PATHS: readonly string[] = [
  VERIFY_TOTP_PATH,
  TWO_FACTOR_DISABLE_PATH,
];

const SESSION_TAKE_OVER_PATHS: readonly string[] = [
  ...SESSION_REPLACING_PATHS,
  CHANGE_PASSWORD_PATH,
];

function isListedPath(
  paths: readonly (string | undefined)[],
  path: string | undefined,
): boolean {
  return paths.includes(path);
}

export function refusesSession(input: {
  twoFactorEnabled: boolean | null | undefined;
  path: string | undefined;
}): boolean {
  return (
    input.twoFactorEnabled === true &&
    !isListedPath(SECOND_FACTOR_SESSION_PATHS, input.path)
  );
}

export async function readSecondFactorOn(input: {
  settingOn: boolean;
  userId: string;
}): Promise<boolean> {
  if (!input.settingOn) {
    return false;
  }
  const { twoFactorEnabled } = await prisma.user.findUniqueOrThrow({
    where: { id: input.userId },
    select: { twoFactorEnabled: true },
  });
  return twoFactorEnabled === true;
}

function assertSessionNotRefused(input: {
  twoFactorEnabled: boolean;
  path: string | undefined;
}): void {
  if (refusesSession(input)) {
    throw new APIError("FORBIDDEN", {
      code: SECOND_FACTOR_REQUIRED,
      message: SECOND_FACTOR_REQUIRED_MESSAGE,
    });
  }
}

export async function assertSecondFactorPath(input: {
  settingOn: boolean;
  path: string | undefined;
  userId: string;
}): Promise<void> {
  const twoFactorEnabled = await readSecondFactorOn(input);
  assertSessionNotRefused({ twoFactorEnabled, path: input.path });
}

export async function removeRefusedSession(sessionId: string): Promise<void> {
  try {
    await prisma.session.deleteMany({ where: { id: sessionId } });
  } catch (error) {
    logger.error("[AUTH] refused session could not be removed", {
      sessionId,
      error,
    });
  }
}

// WHY: deleting the old session waits for a delete in progress and tells whether this request was
// first; a plain read would still find a session that is just being ended.
async function takeOverSession(input: {
  settingOn: boolean;
  context?: GenericEndpointContext | null;
}): Promise<void> {
  const { settingOn, context } = input;
  if (!settingOn || !isListedPath(SESSION_TAKE_OVER_PATHS, context?.path)) {
    return;
  }
  const original = context?.context.session?.session;
  if (!context || !original) {
    return;
  }
  const { count } = await prisma.session.deleteMany({
    where: { id: original.id },
  });
  if (count === 0) {
    throw sessionEnded(context);
  }
}

export async function confirmSecondFactorAfterInsert(input: {
  settingOn: boolean;
  path: string | undefined;
  userId: string;
  sessionId: string;
  context?: GenericEndpointContext | null;
}): Promise<boolean> {
  try {
    const twoFactorEnabled = await readSecondFactorOn(input);
    assertSessionNotRefused({ twoFactorEnabled, path: input.path });
    assertFactorUnchanged({
      settingOn: input.settingOn,
      context: input.context,
      twoFactorEnabled,
    });
    await takeOverSession(input);
    return twoFactorEnabled;
  } catch (error) {
    await removeRefusedSession(input.sessionId);
    throw error;
  }
}

export function replacesTwoFactorSession(input: {
  path: string | undefined;
  currentOrganizationId: unknown;
  newOrganizationId: unknown;
}): boolean {
  return (
    isListedPath(SESSION_REPLACING_PATHS, input.path) &&
    input.currentOrganizationId === input.newOrganizationId
  );
}

export function startsNewVisit(input: {
  path: string | undefined;
  twoFactorEnabled: boolean;
  replacesSession: boolean;
}): boolean {
  if (input.replacesSession) {
    return false;
  }
  return !(input.twoFactorEnabled && input.path === PASSWORD_SIGN_IN_PATH);
}
