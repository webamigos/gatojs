"use server";

import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { trackAudit } from "@/shared/lib/audit";
import {
  forgetRequestAuth,
  readAuthoritativeSession,
} from "@/shared/lib/auth/request-auth";
import { toUserRole } from "@/shared/lib/auth/roles";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import { handleCommandError } from "@/shared/utils/error-handling";
import type { OperationResult } from "@/shared/types/common";
import { canEnterOrganization } from "../organization-access";

const NO_ACCESS = "organizations.no-access";

const organizationIdSchema = idSchema;

export async function enterOrganizationCommand(
  organizationId: unknown,
): Promise<OperationResult> {
  return translateActionResult(await enterOrganization(organizationId));
}

async function enterOrganization(
  organizationId: unknown,
): Promise<OperationResult> {
  try {
    const parsed = organizationIdSchema.safeParse(organizationId);
    if (!parsed.success) {
      return failure(NO_ACCESS);
    }
    const session = await readAuthoritativeSession();
    if (!session?.user) {
      return failure(NO_ACCESS);
    }
    const allowed = await canEnterOrganization({
      userId: session.user.id,
      userRole: toUserRole(session.user.role),
      organizationId: parsed.data,
    });
    if (!allowed) {
      return failure(NO_ACCESS);
    }
    const membership = await prisma.member.findFirst({
      where: { organizationId: parsed.data, userId: session.user.id },
      select: { id: true },
    });
    try {
      await prisma.session.update({
        where: { id: session.session.id },
        data: { activeOrganizationId: parsed.data },
      });
    } finally {
      forgetRequestAuth();
    }
    if (membership === null) {
      await trackAudit({
        organizationId: parsed.data,
        actorUserId: session.user.id,
        action: "organization.entered",
        entityType: "organization",
        entityId: parsed.data,
        serviceMode: true,
      });
    }
    return { success: true };
  } catch (error) {
    return handleCommandError(error, { code: NO_ACCESS });
  }
}
