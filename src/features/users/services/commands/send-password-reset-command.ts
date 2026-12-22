"use server";

import { revalidatePath } from "next/cache";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { DomainError } from "@/shared/utils/error-handling";
import { logger } from "@/shared/lib/logger";
import { getLocale } from "next-intl/server";
import { resolveMailLocale, sendEmail } from "@/shared/lib/mail";
import { passwordResetEmail } from "@/shared/lib/mail/emails";
import type { OperationResult } from "@/shared/types/common";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { sendPasswordResetSchema } from "../../contracts/user-suspension.schemas";
import { resolveAccountAction } from "./resolve-account-action";

type SendPasswordResetResult = OperationResult<{ userId: string }> & {
  warning?: "mail-failed";
};

const sendPasswordReset = defineCommand({
  key: "users.send-password-reset",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: sendPasswordResetSchema,
  failureCode: "users.send-reset-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.password-reset-sent"],
  run: async ({ userId }, context, emit): Promise<SendPasswordResetResult> => {
    if (!passwordEnabled()) {
      return failure("auth.password-sign-in-disabled");
    }
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    const resetUrl = await createPasswordResetUrl(resolved.target.id).catch(
      (cause: unknown) => {
        throw new DomainError("users.send-reset-failed", {
          code: "users.send-reset-failed",
          cause,
        });
      },
    );
    const delivery = await sendEmail({
      template: passwordResetEmail,
      to: resolved.target.email,
      props: { resetUrl },
      locale: resolveMailLocale(await getLocale()),
    });
    if (!delivery.ok) {
      logger.warn("[USERS] password reset mail failed", { userId });
      return { success: true, data: { userId }, warning: "mail-failed" };
    }
    emit("users.password-reset-sent", { userId });
    await trackAudit({
      ...auditActor(context),
      action: "user.password_reset_sent",
      entityType: "user",
      entityId: userId,
    });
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
