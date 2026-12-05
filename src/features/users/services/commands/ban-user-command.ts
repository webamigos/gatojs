"use server";

import { revalidatePath } from "next/cache";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { USER_ROLES } from "@/shared/lib/auth/roles";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  ACCOUNT_ACTION_MESSAGES,
  invalidInputKey,
  type UsersMessageKey,
} from "../../contracts/user-suspension.messages";
import {
  banDurationSeconds,
  banUserSchema,
} from "../../contracts/user-suspension.schemas";
import { applyBan } from "./account-write";
import { resolveAccountAction } from "./resolve-account-action";
import { translateUsersResult } from "./translate-users-result";

type BanUserResult = OperationResult<{
  userId: string;
  banExpires: string | null;
}>;

const MILLISECONDS_PER_SECOND = 1000;

function failure(error: UsersMessageKey): BanUserResult {
  return { success: false, error };
}

async function hasSecondaryStorage(): Promise<boolean> {
  const { auth } = await import("@/shared/lib/auth");
  const options: object = auth.options;
  return "secondaryStorage" in options && Boolean(options.secondaryStorage);
}

async function refusalAfterLostWrite(
  userId: string,
  actorIsSuperadmin: boolean,
): Promise<UsersMessageKey> {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  const promoted =
    current !== null &&
    !actorIsSuperadmin &&
    roleFromStored(current.role) === USER_ROLES.SUPERADMIN;
  return promoted
    ? ACCOUNT_ACTION_MESSAGES.superadminTarget
    : ACCOUNT_ACTION_MESSAGES.alreadySuspended;
}

function expiryOf(now: Date, seconds: number | null): Date | null {
  return seconds === null
    ? null
    : new Date(now.getTime() + seconds * MILLISECONDS_PER_SECOND);
}

const banUser = defineCommand({
  key: "users.ban",
  module: "users",
  access: "global-admin",
  input: banUserSchema,
  failureMessage: "error-ban-failed",
  deniedMessage: "error-denied",
  invalidInputMessage: invalidInputKey,
  events: ["users.banned"],
  translateResult: translateUsersResult,
  run: async (
    { userId, reason, duration },
    context,
    emit,
  ): Promise<BanUserResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.error);
    }
    const now = new Date();
    if (isSuspended(resolved.target, now)) {
      return failure(ACCOUNT_ACTION_MESSAGES.alreadySuspended);
    }
    if (await hasSecondaryStorage()) {
      logger.error("[USERS] Ban refused: secondary storage keeps sessions", {
        userId,
      });
      return failure("error-ban-failed");
    }
    const banExpires = expiryOf(now, banDurationSeconds(duration));
    const actorIsSuperadmin = context.userRole === USER_ROLES.SUPERADMIN;
    const applied = await applyBan({
      userId,
      reason,
      banExpires,
      now,
      actorIsSuperadmin,
    });
    if (!applied) {
      return failure(await refusalAfterLostWrite(userId, actorIsSuperadmin));
    }
    const expiresAt = banExpires?.toISOString() ?? null;
    emit("users.banned", { userId, reason, expiresAt });
    logger.info("[USERS] account action", {
      action: "users.ban",
      actorUserId: context.userId,
      userId,
    });
    revalidatePath("/users");
    return { success: true, data: { userId, banExpires: expiresAt } };
  },
});

export async function banUserCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<BanUserResult> {
  return runCommand(banUser, input, confirmation);
}
