"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { env } from "@/env";
import type { Locale } from "@/i18n/config";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { signInPageUrl } from "@/shared/lib/auth/magic-link-url";
import { prisma } from "@/shared/lib/prisma";
import { logger } from "@/shared/lib/logger";
import { BETTER_AUTH_DEFAULT_INVITATION_LIFETIME_MS } from "@/shared/lib/auth/invitation-lifetime";
import { withInviteSignup } from "@/shared/lib/auth/invite-signup-scope";
import { createWelcomeSetPasswordUrl } from "@/shared/lib/auth/welcome-set-password";
import { getLocale } from "next-intl/server";
import {
  resolveMailLocale,
  sendEmail,
  type SendEmailResult,
} from "@/shared/lib/mail";
import {
  welcomeSetPasswordEmail,
  welcomeSignInEmail,
} from "@/shared/lib/mail/emails";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { inviteUserSchema } from "../../contracts/user-account.schemas";
import type { OperationResult } from "@/shared/types/common";

type RequestHeaders = Awaited<ReturnType<typeof headers>>;

type InviteUserResult = OperationResult<{ userId: string }> & {
  warning?: "mail-failed";
};

type WelcomeRecipient = { name: string; email: string; userId: string };

const inviteUser = defineCommand({
  key: "users.invite",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: inviteUserSchema,
  failureCode: "users.invite-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  events: ["users.invited", "organizations.member-added"],
  run: async (
    { name, email, role },
    context,
    emit,
  ): Promise<InviteUserResult> => {
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      return failure("users.invite-email-exists");
    }

    const invitation = await prisma.invitation.create({
      data: {
        organizationId: context.organizationId,
        email,
        role,
        inviterId: context.userId,
        expiresAt: new Date(
          Date.now() + BETTER_AUTH_DEFAULT_INVITATION_LIFETIME_MS,
        ),
      },
      select: { id: true },
    });

    const requestHeaders = await headers();
    const { userId, memberId } = await registerInvitedUser(
      {
        name,
        email,
        invitationId: invitation.id,
        organizationId: context.organizationId,
      },
      requestHeaders,
    );
    emit("users.invited", { invitationId: invitation.id, email, role });
    if (memberId !== null) {
      emit("organizations.member-added", { memberId, userId, role });
    }

    const mailSent = await sendWelcomeEmailBestEffort({ name, email, userId });

    revalidatePath("/users");
    return mailSent
      ? { success: true, data: { userId } }
      : { success: true, data: { userId }, warning: "mail-failed" };
  },
});

export async function inviteUserCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<InviteUserResult> {
  return runCommand(inviteUser, input, confirmation);
}

async function registerInvitedUser(
  data: {
    name: string;
    email: string;
    invitationId: string;
    organizationId: string;
  },
  requestHeaders: RequestHeaders,
): Promise<{ userId: string; memberId: string | null }> {
  const { auth } = await import("@/shared/lib/auth");
  const body = {
    name: data.name,
    email: data.email,
    password: randomBytes(96).toString("base64url"),
    invitationId: data.invitationId,
  };

  try {
    const { result, memberId } = await withInviteSignup(() =>
      auth.api.signUpEmail({ body, headers: requestHeaders }),
    );
    return { userId: result.user.id, memberId };
  } catch (error) {
    await discardInvitation(data.invitationId, data.organizationId);
    throw error;
  }
}

async function discardInvitation(
  invitationId: string,
  organizationId: string,
): Promise<void> {
  try {
    await prisma.invitation.delete({
      where: { id: invitationId, organizationId },
    });
  } catch (error) {
    logger.error("[USERS] Failed to discard invitation", {
      err: error,
    });
  }
}

async function sendWelcomeEmail(
  { name, email, userId }: WelcomeRecipient,
  locale: Locale,
): Promise<SendEmailResult> {
  if (!passwordEnabled()) {
    return sendEmail({
      template: welcomeSignInEmail,
      to: email,
      props: {
        name,
        signInUrl: signInPageUrl({ appUrl: env.APP_URL, locale, email }),
      },
      locale,
    });
  }
  return sendEmail({
    template: welcomeSetPasswordEmail,
    to: email,
    props: { name, resetUrl: await createWelcomeSetPasswordUrl(userId) },
    locale,
  });
}

async function sendWelcomeEmailBestEffort(
  recipient: WelcomeRecipient,
): Promise<boolean> {
  try {
    const delivery = await sendWelcomeEmail(
      recipient,
      resolveMailLocale(await getLocale()),
    );
    if (!delivery.ok) {
      logger.error("[USERS] Welcome email not delivered", {
        userId: recipient.userId,
        err: delivery.code,
      });
      return false;
    }
    return true;
  } catch (error) {
    logger.error("[USERS] Failed to send welcome email", {
      userId: recipient.userId,
      err: error,
    });
    return false;
  }
}
