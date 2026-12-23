"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { DomainError } from "@/shared/utils/error-handling";
import { logger } from "@/shared/lib/logger";
import { resolveMailLocale } from "@/shared/lib/mail";
import { USER_ROLES } from "@/shared/lib/auth/roles";
import type { OperationResult } from "@/shared/types/common";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { resetTwoFactorSchema } from "../../contracts/user-suspension.schemas";
import { applyTwoFactorReset } from "./account-write";
import { hasSecondaryStorage } from "./has-secondary-storage";
import { resolveAccountAction } from "./resolve-account-action";
import { sendTwoFactorResetMail } from "./send-two-factor-reset-mail";

type ResetTwoFactorResult = OperationResult<{ userId: string }> & {
  warning?: "mail-failed";
};

const resetTwoFactor = defineCommand({
  key: "users.reset-two-factor",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: resetTwoFactorSchema,
  failureCode: "users.reset-two-factor-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.two-factor-reset"],
  run: async ({ userId }, context, emit): Promise<ResetTwoFactorResult> => {
    const resolved = await resolveAccountAction({ userId, context });
    if (!resolved.ok) {
      return failure(resolved.code);
    }
    if (await hasSecondaryStorage()) {
      logger.error(
        "[USERS] Two-factor reset refused: secondary storage keeps sessions",
        {
          userId,
        },
      );
      return failure("users.reset-two-factor-failed");
    }
    const outcome = await applyTwoFactorReset({
      userId,
      actorIsSuperadmin: context.userRole === USER_ROLES.SUPERADMIN,
      onApplied: (tx) => emit("users.two-factor-reset", { userId }, { tx }),
    }).catch((cause: unknown) => {
      throw new DomainError("users.reset-two-factor-failed", {
        code: "users.reset-two-factor-failed",
        cause,
      });
    });
    if (outcome === "not-enabled") {
      return failure("users.two-factor-not-enabled");
    }
    await trackAudit({
      ...auditActor(context),
      action: "user.two_factor_reset",
      entityType: "user",
      entityId: userId,
    });
    logger.info("[USERS] account action", {
      action: "users.reset-two-factor",
      actorUserId: context.userId,
      userId,
    });
    const mailSent = await sendTwoFactorResetMail({
      userId,
      email: resolved.target.email,
      locale: resolveMailLocale(await getLocale()),
    });
    revalidatePath("/users");
    return {
      success: true,
      data: { userId },
      ...(mailSent ? {} : { warning: "mail-failed" as const }),
    };
  },
});

export async function resetTwoFactorCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<ResetTwoFactorResult> {
  return runCommand(resetTwoFactor, input, confirmation);
}
