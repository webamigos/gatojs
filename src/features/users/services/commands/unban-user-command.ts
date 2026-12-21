"use server";

import { revalidatePath } from "next/cache";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import {
  ACCOUNT_ACTION_CODES,
  invalidInputCode,
} from "../../contracts/user-suspension.messages";
import { unbanUserSchema } from "../../contracts/user-suspension.schemas";
import { applyUnban } from "./account-write";
import { resolveAccountAction } from "./resolve-account-action";

type UnbanUserResult = OperationResult<{ userId: string }>;

const unbanUser = defineCommand({
  key: "users.unban",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: unbanUserSchema,
  failureCode: "users.unban-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.unbanned"],
  run: async ({ userId }, context, emit): Promise<UnbanUserResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    const now = new Date();
    if (!isSuspended(resolved.target, now)) {
      return failure(ACCOUNT_ACTION_CODES.notSuspended);
    }
    const applied = await applyUnban({
      userId,
      now,
      onApplied: (tx) => emit("users.unbanned", { userId }, { tx }),
    });
    if (!applied) {
      return failure(ACCOUNT_ACTION_CODES.notSuspended);
    }
    await trackAudit({
      ...auditActor(context),
      action: "user.unsuspended",
      entityType: "user",
      entityId: userId,
    });
    logger.info("[USERS] account action", {
      action: "users.unban",
      actorUserId: context.userId,
      userId,
    });
    revalidatePath("/users");
    return { success: true, data: { userId } };
  },
});

export async function unbanUserCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<UnbanUserResult> {
  return runCommand(unbanUser, input, confirmation);
}
