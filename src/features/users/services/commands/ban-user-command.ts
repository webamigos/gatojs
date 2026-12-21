"use server";

import { revalidatePath } from "next/cache";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { isGlobalAdmin, USER_ROLES } from "@/shared/lib/auth/roles";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  ACCOUNT_ACTION_CODES,
  invalidInputCode,
} from "../../contracts/user-suspension.messages";
import {
  banDurationSeconds,
  banUserSchema,
} from "../../contracts/user-suspension.schemas";
import { applyBan } from "./account-write";
import { hasSecondaryStorage } from "./has-secondary-storage";
import { resolveAccountAction } from "./resolve-account-action";

type BanUserResult = OperationResult<{
  userId: string;
  banExpires: string | null;
}>;

const MILLISECONDS_PER_SECOND = 1000;

async function refusalAfterLostWrite(
  userId: string,
  actorIsSuperadmin: boolean,
): Promise<string> {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  const promoted =
    current !== null &&
    !actorIsSuperadmin &&
    roleFromStored(current.role) === USER_ROLES.SUPERADMIN;
  return promoted
    ? ACCOUNT_ACTION_CODES.superadminTarget
    : ACCOUNT_ACTION_CODES.alreadySuspended;
}

function expiryOf(now: Date, seconds: number | null): Date | null {
  return seconds === null
    ? null
    : new Date(now.getTime() + seconds * MILLISECONDS_PER_SECOND);
}

const banUser = defineCommand({
  key: "users.ban",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: banUserSchema,
  failureCode: "users.ban-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.banned"],
  run: async (
    { userId, reason, duration },
    context,
    emit,
  ): Promise<BanUserResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    const now = new Date();
    if (isSuspended(resolved.target, now)) {
      return failure(ACCOUNT_ACTION_CODES.alreadySuspended);
    }
    if (await hasSecondaryStorage()) {
      logger.error("[USERS] Ban refused: secondary storage keeps sessions", {
        userId,
      });
      return failure("users.ban-failed");
    }
    const banExpires = expiryOf(now, banDurationSeconds(duration));
    const actorIsSuperadmin = context.userRole === USER_ROLES.SUPERADMIN;
    const expiresAt = banExpires?.toISOString() ?? null;
    const outcome = await applyBan({
      userId,
      reason,
      banExpires,
      now,
      actorIsSuperadmin,
      targetIsGlobalAdmin: isGlobalAdmin(resolved.target.role),
      onApplied: (tx) =>
        emit("users.banned", { userId, reason, expiresAt }, { tx }),
    });
    if (outcome === "last-admin") {
      return failure(ACCOUNT_ACTION_CODES.lastAdmin);
    }
    if (outcome === "lost-write") {
      return failure(await refusalAfterLostWrite(userId, actorIsSuperadmin));
    }
    await trackAudit({
      ...auditActor(context),
      action: "user.suspended",
      entityType: "user",
      entityId: userId,
      newData: { reason, expiresAt },
    });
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
