"use server";

import { revalidatePath } from "next/cache";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { logger } from "@/shared/lib/logger";
import { sendPasswordResetEmail } from "@/shared/lib/mailer";
import type { OperationResult } from "@/shared/types/common";
import { DomainError } from "@/shared/utils/error-handling";
import { invalidInputKey } from "../../contracts/user-suspension.messages";
import { sendPasswordResetSchema } from "../../contracts/user-suspension.schemas";
import { resolveAccountAction } from "./resolve-account-action";
import { translateUsersResult } from "./translate-users-result";

type SendPasswordResetResult = OperationResult<{ userId: string }> & {
  warning?: "mail-failed";
};

const sendPasswordReset = defineCommand({
  key: "users.send-password-reset",
  module: "users",
  access: "global-admin",
  input: sendPasswordResetSchema,
  failureMessage: "error-send-reset-failed",
  deniedMessage: "error-denied",
  invalidInputMessage: invalidInputKey,
  events: ["users.password-reset-sent"],
  translateResult: translateUsersResult,
  run: async ({ userId }, context, emit): Promise<SendPasswordResetResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return { success: false, error: resolved.error };
    }
    const resetUrl = await createPasswordResetUrl(resolved.target.id).catch(
      (cause: unknown) => {
        throw new DomainError("error-send-reset-failed", { cause });
      },
    );
    const delivery = await sendPasswordResetEmail({
      to: resolved.target.email,
      resetUrl,
    });
    if (delivery.error) {
      logger.warn("[USERS] password reset mail failed", { userId });
      return { success: true, data: { userId }, warning: "mail-failed" };
    }
    emit("users.password-reset-sent", { userId });
    logger.info("[USERS] account action", {
      action: "users.send-password-reset",
      actorUserId: context.userId,
      userId,
    });
    revalidatePath("/users");
    return { success: true, data: { userId } };
  },
});

export async function sendPasswordResetCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<SendPasswordResetResult> {
  return runCommand(sendPasswordReset, input, confirmation);
}
