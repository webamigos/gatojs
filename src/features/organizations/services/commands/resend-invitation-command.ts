"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { env } from "@/env";
import { BETTER_AUTH_DEFAULT_INVITATION_LIFETIME_MS } from "@/shared/lib/auth/invitation-lifetime";
import { sendInvitationMail } from "@/shared/lib/auth/invitation-mail";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { decideRoleAssignment } from "@/shared/lib/auth/role-assignment";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { sameEmail } from "@/shared/lib/email-filter";
import { logger } from "@/shared/lib/logger";
import { resolveMailLocale } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import { credentialLimiter } from "@/shared/lib/rate-limit";
import type { OperationResult } from "@/shared/types/common";
import { resendInvitationSchema } from "../../contracts/organization-invitation.schemas";

type ResendInvitationResult = OperationResult<{ invitationId: string }> & {
  warning?: "mail-failed";
};

interface ResentInvitation {
  id: string;
  email: string;
  organizationName: string;
  senderId: string;
}

const MINUTE_RULE = { windowSeconds: 60, max: 1 };
const HOUR_RULE = { windowSeconds: 3600, max: 5 };

const resendInvitation = defineCommand({
  key: "organizations.resend-invitation",
  blockedWhenImpersonating: true,
  module: "organizations",
  access: "member",
  input: resendInvitationSchema,
  failureCode: "organizations.invitation-resend-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["users.invitation-resent"],
  run: async (
    { invitationId },
    context,
    emit,
  ): Promise<ResendInvitationResult> => {
    const { organizationId, userId, userRole, memberRole } = context;
    if (!env.MULTI_ORG && !isGlobalAdmin(userRole)) {
      return failure("core.denied");
    }
    const invitation = await prisma.invitation.findFirst({
      where: { id: invitationId, organizationId, status: "pending" },
      select: {
        id: true,
        email: true,
        role: true,
        organization: { select: { name: true } },
      },
    });
    if (invitation === null) {
      return failure("organizations.invitation-not-pending");
    }
    const { id, email, role } = invitation;

    const decision = decideRoleAssignment({
      catalog: roleCatalog,
      actor: { userRole, memberRole: memberRole ?? null },
      requestedRole: role,
      targetCurrentRole: null,
    });
    if (!decision.allowed) {
      return failure("core.denied");
    }
    if (await isMember(organizationId, email)) {
      return failure("organizations.invitation-already-member");
    }
    if (await hasOtherActiveInvitation({ id, organizationId, email })) {
      return failure("organizations.invitation-other-active");
    }
    if (!(await mayResendNow(id))) {
      return failure("organizations.invitation-resend-limit");
    }

    const extended = await prisma.invitation.updateMany({
      where: { id, organizationId, status: "pending" },
      data: {
        expiresAt: new Date(
          Date.now() + BETTER_AUTH_DEFAULT_INVITATION_LIFETIME_MS,
        ),
      },
    });
    if (extended.count === 0) {
      return failure("organizations.invitation-not-pending");
    }
    emit("users.invitation-resent", { invitationId: id, email, role });

    const mailSent = await sendMailBestEffort({
      id,
      email,
      organizationName: invitation.organization.name,
      senderId: userId,
    });

    revalidatePath("/users");
    return mailSent
      ? { success: true, data: { invitationId: id } }
      : { success: true, data: { invitationId: id }, warning: "mail-failed" };
  },
});

export async function resendInvitationCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<ResendInvitationResult> {
  return runCommand(resendInvitation, input, confirmation);
}

async function isMember(
  organizationId: string,
  email: string,
): Promise<boolean> {
  const member = await prisma.member.findFirst({
    where: { organizationId, user: { email: sameEmail(email) } },
    select: { id: true },
  });
  return member !== null;
}

async function hasOtherActiveInvitation({
  id,
  organizationId,
  email,
}: {
  id: string;
  organizationId: string;
  email: string;
}): Promise<boolean> {
  const other = await prisma.invitation.findFirst({
    where: {
      id: { not: id },
      organizationId,
      status: "pending",
      expiresAt: { gt: new Date() },
      email: sameEmail(email),
    },
    select: { id: true },
  });
  return other !== null;
}

async function mayResendNow(invitationId: string): Promise<boolean> {
  const limiter = credentialLimiter();
  const minute = await limiter.consume(
    `invitation-resend:minute:${invitationId}`,
    MINUTE_RULE,
  );
  if (!minute.allowed) {
    return false;
  }
  const hour = await limiter.consume(
    `invitation-resend:hour:${invitationId}`,
    HOUR_RULE,
  );
  return hour.allowed;
}

async function sendMailBestEffort({
  senderId,
  ...invitation
}: ResentInvitation): Promise<boolean> {
  try {
    const sender = await prisma.user.findUnique({
      where: { id: senderId },
      select: { name: true },
    });
    const delivery = await sendInvitationMail({
      ...invitation,
      inviterName: sender?.name,
      locale: resolveMailLocale(await getLocale()),
    });
    if (!delivery.ok) {
      logger.error("[ORG] Invitation email not delivered", {
        invitationId: invitation.id,
        code: delivery.code,
      });
    }
    return delivery.ok;
  } catch (error) {
    logger.error("[ORG] Failed to send the invitation email", {
      invitationId: invitation.id,
      err: error instanceof Error ? error.name : "unknown",
    });
    return false;
  }
}
