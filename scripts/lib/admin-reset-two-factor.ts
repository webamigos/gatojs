import { parseArgs } from "node:util";
import { defaultLocale } from "@/i18n/config";
import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import { applyTwoFactorReset } from "@/features/users/services/commands/account-write";
import { hasSecondaryStorage } from "@/features/users/services/commands/has-secondary-storage";
import { sendTwoFactorResetMail } from "@/features/users/services/commands/send-two-factor-reset-mail";

export type AdminResetTwoFactorOptions = {
  email: string;
  yes: boolean;
  confirm: (question: string) => Promise<boolean>;
};

export class AdminResetTwoFactorError extends Error {
  name = "AdminResetTwoFactorError";
}

export function parseAdminResetTwoFactorArgs(argv: string[]): {
  email: string;
  yes: boolean;
} {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: "string" },
      yes: { type: "boolean", default: false },
    },
  });
  if (!values.email) {
    throw new AdminResetTwoFactorError("Pass --email");
  }
  return { email: values.email, yes: values.yes };
}

export async function adminResetTwoFactor(
  options: AdminResetTwoFactorOptions,
): Promise<{ warning?: "mail-failed" }> {
  const email = options.email.toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true },
  });
  if (!user) {
    throw new AdminResetTwoFactorError(`No user with email ${options.email}`);
  }

  const approved =
    options.yes ||
    (await options.confirm(
      `Reset two-factor authentication for ${user.email} and end all their sessions? [y/N]`,
    ));
  if (!approved) {
    throw new AdminResetTwoFactorError("Aborted");
  }

  if (await hasSecondaryStorage()) {
    throw new AdminResetTwoFactorError(
      "Secondary storage keeps sessions; this script cannot end them, so nothing was reset",
    );
  }

  let deliverAfterCommit: () => Promise<void> = async () => undefined;
  const outcome = await applyTwoFactorReset({
    userId: user.id,
    actorIsSuperadmin: true,
    onApplied: async (tx) => {
      const { afterCommit } = await emitEvent(
        { organizationId: null, actorUserId: null },
        "users.two-factor-reset",
        { userId: user.id },
        { tx },
      );
      deliverAfterCommit = afterCommit;
    },
  });
  if (outcome === "not-enabled") {
    throw new AdminResetTwoFactorError(
      "Two-factor authentication is not on for this account",
    );
  }
  await deliverAfterCommit();

  const mailSent = await sendTwoFactorResetMail({
    userId: user.id,
    email: user.email,
    locale: defaultLocale,
  });
  return mailSent ? {} : { warning: "mail-failed" };
}
