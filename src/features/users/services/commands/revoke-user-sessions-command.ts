"use server";

import { revalidatePath } from "next/cache";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { DomainError } from "@/shared/utils/error-handling";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { revokeSessionsSchema } from "../../contracts/user-suspension.schemas";
import { purgeSessions } from "./account-write";
import { hasSecondaryStorage } from "./has-secondary-storage";
import { resolveAccountAction } from "./resolve-account-action";

type RevokeUserSessionsResult = OperationResult<{ userId: string }>;

const revokeUserSessions = defineCommand({
  key: "users.revoke-sessions",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: revokeSessionsSchema,
  failureCode: "users.revoke-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.sessions-revoked"],
  run: async ({ userId }, context, emit): Promise<RevokeUserSessionsResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    if (await hasSecondaryStorage()) {
      logger.error("[USERS] Revoke refused: secondary storage keeps sessions", {
        userId,
      });
      return failure("users.revoke-failed");
    }
    try {
      await purgeSessions(userId, (tx) =>
        emit("users.sessions-revoked", { userId }, { tx }),
      );
    } catch (cause) {
      throw new DomainError("users.revoke-failed", {
        code: "users.revoke-failed",
        cause,
      });
    }
    await trackAudit({
      ...auditActor(context),
      action: "user.sessions_revoked",
      entityType: "user",
      entityId: userId,
    });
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
