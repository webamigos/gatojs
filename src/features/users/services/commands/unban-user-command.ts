"use server";

import { revalidatePath } from "next/cache";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import {
  ACCOUNT_ACTION_MESSAGES,
  invalidInputKey,
} from "../../contracts/user-suspension.messages";
import { unbanUserSchema } from "../../contracts/user-suspension.schemas";
import { applyUnban } from "./account-write";
import { resolveAccountAction } from "./resolve-account-action";
import { translateUsersResult } from "./translate-users-result";

type UnbanUserResult = OperationResult<{ userId: string }>;

const unbanUser = defineCommand({
  key: "users.unban",
  module: "users",
  access: "global-admin",
  input: unbanUserSchema,
  failureMessage: "error-unban-failed",
  deniedMessage: "error-denied",
  invalidInputMessage: invalidInputKey,
  events: ["users.unbanned"],
  translateResult: translateUsersResult,
  run: async ({ userId }, context, emit): Promise<UnbanUserResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return { success: false, error: resolved.error };
    }
    const now = new Date();
    if (!isSuspended(resolved.target, now)) {
      return { success: false, error: ACCOUNT_ACTION_MESSAGES.notSuspended };
    }
    if (!(await applyUnban({ userId, now }))) {
      return { success: false, error: ACCOUNT_ACTION_MESSAGES.notSuspended };
    }
    emit("users.unbanned", { userId });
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
