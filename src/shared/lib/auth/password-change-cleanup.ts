import type { GenericEndpointContext } from "better-auth";
import { APIError } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { endUserSessions } from "./user-sessions";

export const CHANGE_PASSWORD_PATH = "/change-password";
export const RESET_PASSWORD_PATH = "/reset-password";

const WAITING_SIGN_IN_PREFIX = "2fa-";

type HookContext = GenericEndpointContext | null | undefined;

const passwordsStored = new WeakSet<GenericEndpointContext["context"]>();

// WHY: reading the session at the start of the request already queued a fresh cached copy of it,
// which would stay readable for minutes after the refusal.
export function sessionEnded(context: GenericEndpointContext): APIError {
  deleteSessionCookie(context);
  return new APIError("UNAUTHORIZED", {
    code: "SESSION_EXPIRED",
    message: "Session expired",
  });
}

async function requireAliveSessionId(
  context: GenericEndpointContext,
): Promise<string> {
  const session = context.context.session?.session;
  if (!session) {
    throw sessionEnded(context);
  }
  const alive = await prisma.session.count({ where: { id: session.id } });
  if (alive === 0) {
    throw sessionEnded(context);
  }
  return session.id;
}

export async function assertPasswordChangeSessionAlive(input: {
  settingOn: boolean;
  context: HookContext;
}): Promise<void> {
  const { settingOn, context } = input;
  if (!settingOn || context?.path !== CHANGE_PASSWORD_PATH) {
    return;
  }
  await requireAliveSessionId(context);
}

// WHY: false stops better-auth from deleting any session; the one that sent the request stays
// until the new session takes over from it, so ending all sessions meanwhile is noticed.
export async function keepPasswordChangeSession(input: {
  settingOn: boolean;
  context: HookContext;
  userId: string;
}): Promise<false | void> {
  const { settingOn, context, userId } = input;
  if (!settingOn || context?.path !== CHANGE_PASSWORD_PATH) {
    return;
  }
  const exceptSessionId = await requireAliveSessionId(context);
  await endUserSessions(prisma, userId, { exceptSessionId });
  return false;
}

export function passwordWasStored(
  context: GenericEndpointContext["context"],
): boolean {
  return passwordsStored.has(context);
}

export function assertFactorUnchanged(input: {
  settingOn: boolean;
  context: HookContext;
  twoFactorEnabled: boolean;
}): void {
  const { settingOn, context, twoFactorEnabled } = input;
  if (!settingOn || context?.path !== CHANGE_PASSWORD_PATH) {
    return;
  }
  const enabledAtStart =
    context.context.session?.user.twoFactorEnabled === true;
  if (enabledAtStart !== twoFactorEnabled) {
    throw sessionEnded(context);
  }
}

async function runLogged(
  message: string,
  source: { path: string; userId: string },
  run: () => Promise<unknown>,
): Promise<void> {
  try {
    await run();
  } catch (error) {
    logger.error(message, { ...source, error });
  }
}

async function endWaitingSignIns(source: {
  path: string;
  userId: string;
}): Promise<void> {
  await runLogged("[AUTH] Waiting sign-ins could not be ended", source, () =>
    prisma.verification.deleteMany({
      where: {
        value: source.userId,
        identifier: { startsWith: WAITING_SIGN_IN_PREFIX },
      },
    }),
  );
}

export async function cleanUpAfterPasswordStored(input: {
  settingOn: boolean;
  context: HookContext;
  userId: string;
}): Promise<void> {
  const { settingOn, context, userId } = input;
  if (settingOn && context?.path === CHANGE_PASSWORD_PATH) {
    passwordsStored.add(context.context);
    await endWaitingSignIns({ path: CHANGE_PASSWORD_PATH, userId });
  }
}

export async function cleanUpAfterSessionReplaced(input: {
  context: HookContext;
  userId: string;
  sessionId: string;
}): Promise<void> {
  const { context, userId, sessionId } = input;
  if (context?.path !== CHANGE_PASSWORD_PATH) {
    return;
  }
  await runLogged(
    "[AUTH] Other sessions could not be ended",
    { path: CHANGE_PASSWORD_PATH, userId },
    () => endUserSessions(prisma, userId, { exceptSessionId: sessionId }),
  );
}

export async function cleanUpAfterPasswordReset(input: {
  settingOn: boolean;
  userId: string;
}): Promise<void> {
  const { settingOn, userId } = input;
  const source = { path: RESET_PASSWORD_PATH, userId };
  if (settingOn) {
    await endWaitingSignIns(source);
  }
  await runLogged("[AUTH] Sessions could not be ended", source, () =>
    endUserSessions(prisma, userId),
  );
}
