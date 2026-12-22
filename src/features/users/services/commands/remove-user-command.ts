"use server";

import { revalidatePath } from "next/cache";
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
import { removeUserSchema } from "../../contracts/user-remove.schemas";
import { applyRemove } from "./account-write";
import { hasSecondaryStorage } from "./has-secondary-storage";
import { resolveAccountAction } from "./resolve-account-action";

type RemoveUserResult = OperationResult<{ userId: string }>;

const removeUser = defineCommand({
  key: "users.remove",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: removeUserSchema,
  failureCode: "users.remove-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.removed"],
  run: async ({ userId }, context, emit): Promise<RemoveUserResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    if (await hasSecondaryStorage()) {
      logger.error("[USERS] Remove refused: secondary storage keeps sessions", {
        userId,
      });
      return failure("users.remove-failed");
    }
    const stored = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (stored === null) {
      return failure("users.remove-failed");
    }
    const { outcome } = await applyRemove({
      userId,
      actorUserId: context.userId,
      readRole: stored.role,
      now: new Date(),
      actorIsSuperadmin: context.userRole === USER_ROLES.SUPERADMIN,
      targetIsGlobalAdmin: isGlobalAdmin(resolved.target.role),
      onApplied: (tx) => emit("users.removed", { userId }, { tx }),
    });
    if (outcome === "last-admin") {
      return failure(ACCOUNT_ACTION_CODES.lastAdmin);
    }
    if (outcome === "last-owner") {
      return failure(ACCOUNT_ACTION_CODES.lastOwner);
    }
    if (outcome === "lost-write") {
      return failure("users.remove-failed");
    }
    await trackAudit({
      ...auditActor(context),
      action: "user.removed",
      entityType: "user",
      entityId: userId,
    });
    logger.info("[USERS] account action", {
      action: "users.remove",
      actorUserId: context.userId,
      userId,
    });
    revalidatePath("/users");
    return { success: true, data: { userId } };
  },
});

export async function removeUserCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<RemoveUserResult> {
  return runCommand(removeUser, input, confirmation);
}
