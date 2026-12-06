"use server";

import { revalidatePath } from "next/cache";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { DomainError } from "@/shared/utils/error-handling";
import { invalidInputKey } from "../../contracts/user-suspension.messages";
import { revokeSessionsSchema } from "../../contracts/user-suspension.schemas";
import { purgeSessions } from "./account-write";
import { hasSecondaryStorage } from "./has-secondary-storage";
import { resolveAccountAction } from "./resolve-account-action";
import { translateUsersResult } from "./translate-users-result";

type RevokeUserSessionsResult = OperationResult<{ userId: string }>;

const revokeUserSessions = defineCommand({
  key: "users.revoke-sessions",
  module: "users",
  access: "global-admin",
  input: revokeSessionsSchema,
  failureMessage: "error-revoke-failed",
  deniedMessage: "error-denied",
  invalidInputMessage: invalidInputKey,
  events: ["users.sessions-revoked"],
  translateResult: translateUsersResult,
  run: async ({ userId }, context, emit): Promise<RevokeUserSessionsResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return { success: false, error: resolved.error };
    }
    if (await hasSecondaryStorage()) {
      logger.error("[USERS] Revoke refused: secondary storage keeps sessions", {
        userId,
      });
      return { success: false, error: "error-revoke-failed" };
    }
    try {
      await purgeSessions(userId);
    } catch (cause) {
      throw new DomainError("error-revoke-failed", { cause });
    }
    emit("users.sessions-revoked", { userId });
    logger.info("[USERS] account action", {
      action: "users.revoke-sessions",
      actorUserId: context.userId,
      userId,
    });
    revalidatePath("/users");
    return { success: true, data: { userId } };
  },
});

export async function revokeUserSessionsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<RevokeUserSessionsResult> {
  return runCommand(revokeUserSessions, input, confirmation);
}
