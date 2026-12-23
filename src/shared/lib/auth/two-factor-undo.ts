import type { GenericEndpointContext } from "better-auth";
import {
  removeFactorOfLiveSession,
  restoreRemovedFactor,
  turnOffUnconfirmedFactor,
  type RemovedFactor,
} from "@/features/users/services/commands/account-write";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { sessionEnded } from "./password-change-cleanup";
import { TWO_FACTOR_DISABLE_PATH } from "./two-factor-paths";

type RequestContext = GenericEndpointContext["context"];

const removedFactors = new WeakMap<RequestContext, RemovedFactor>();

// WHY: better-auth clears the flag and the row in two writes; done before them in one transaction,
// an admin reset comes before or after both, so a refusal puts back only what this request removed.
export async function removeFactorBeforeDisable(input: {
  settingOn: boolean;
  context: GenericEndpointContext | null | undefined;
}): Promise<void> {
  const { settingOn, context } = input;
  if (!settingOn || context?.path !== TWO_FACTOR_DISABLE_PATH) {
    return;
  }
  const current = context.context.session;
  if (!current) {
    throw sessionEnded(context);
  }
  const removed = await removeFactorOfLiveSession({
    userId: current.user.id,
    sessionId: current.session.id,
  });
  if (removed === "session-ended") {
    throw sessionEnded(context);
  }
  removedFactors.set(context.context, removed);
}

async function undoOnFailure<T>(
  userId: string,
  run: () => Promise<T>,
  undo: () => Promise<void>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    try {
      await undo();
    } catch (undoError) {
      logger.error("[AUTH] Two-factor change could not be undone", {
        userId,
        error: undoError,
      });
    }
    throw error;
  }
}

export function restoreFactorOnFailure<T>(
  userId: string,
  context: RequestContext,
  run: () => Promise<T>,
): Promise<T> {
  return undoOnFailure(userId, run, async () => {
    const removed = removedFactors.get(context);
    if (removed?.factor) {
      await restoreRemovedFactor({ ...removed, factor: removed.factor });
    }
  });
}

// WHY: better-auth has already confirmed the factor when this read runs; a failed read says nothing
// about the row, and an error here would skip ending the other sessions, the event and the mail.
async function isFactorKnownUnconfirmed(userId: string): Promise<boolean> {
  try {
    const confirmed = await prisma.user.count({
      where: {
        id: userId,
        twoFactorEnabled: true,
        twoFactor: { verified: true },
      },
    });
    return confirmed === 0;
  } catch (error) {
    logger.error("[AUTH] Confirmed two-factor row could not be checked", {
      userId,
      error,
    });
    return false;
  }
}

// WHY: better-auth sets the flag before it marks the row as confirmed; a flag without a confirmed
// row asks for a code that no authenticator can give.
export function confirmFactorOrTurnOff<T>(
  userId: string,
  run: () => Promise<T>,
  refuse: () => Promise<never>,
): Promise<T> {
  return undoOnFailure(
    userId,
    async () => {
      const result = await run();
      return (await isFactorKnownUnconfirmed(userId)) ? refuse() : result;
    },
    () => turnOffUnconfirmedFactor(userId),
  );
}
