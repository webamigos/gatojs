"use server";

import { randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/shared/lib/prisma";
import { logger } from "@/shared/lib/logger";
import { withInviteSignup } from "@/shared/lib/auth/invite-signup-scope";
import { createWelcomeSetPasswordUrl } from "@/shared/lib/auth/welcome-set-password";
import { getLocale } from "next-intl/server";
import { resolveMailLocale, sendEmail } from "@/shared/lib/mail";
import { welcomeSetPasswordEmail } from "@/shared/lib/mail/emails";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { invalidInputCode } from "../../contracts/user-suspension.messages";
import { inviteUserSchema } from "../../contracts/user-account.schemas";
import { globalAdminMayAssign } from "../../contracts/organization-role-rule";
import type { OperationResult } from "@/shared/types/common";

type RequestHeaders = Awaited<ReturnType<typeof headers>>;

type InviteUserResult = OperationResult<{ userId: string }> & {
  warning?: "mail-failed";
};

const INVITATION_TTL_MS = 48 * 60 * 60 * 1000;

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
    if (
      !globalAdminMayAssign({
        requestedRole: role,
        targetCurrentRole: null,
        actorRole: context.userRole,
      })
    ) {
      return failure("users.role-not-assignable");
    }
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
        expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
      },
      select: { id: true },
    });

    const requestHeaders = await headers();
    const { userId, memberId } = await registerInvitedUser(
      { name, email, invitationId: invitation.id },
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
  data: { name: string; email: string; invitationId: string },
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
    await discardInvitation(data.invitationId);
    throw error;
  }
}

async function discardInvitation(invitationId: string): Promise<void> {
  try {
    await prisma.invitation.delete({ where: { id: invitationId } });
  } catch (error) {
    logger.error("[USERS] Failed to discard invitation", {
      err: error,
    });
  }
}

async function sendWelcomeEmailBestEffort(recipient: {
  name: string;
  email: string;
  userId: string;
}): Promise<boolean> {
  try {
    const resetUrl = await createWelcomeSetPasswordUrl(recipient.userId);
    const delivery = await sendEmail({
      template: welcomeSetPasswordEmail,
      to: recipient.email,
      props: { name: recipient.name, resetUrl },
      locale: resolveMailLocale(await getLocale()),
    });
    if (!delivery.ok) {
      logger.error("[USERS] Welcome set-password email not delivered", {
        userId: recipient.userId,
        err: delivery.code,
      });
      return false;
    }
    return true;
  } catch (error) {
    logger.error("[USERS] Failed to send set-password email", {
      userId: recipient.userId,
      err: error,
    });
    return false;
  }
}
