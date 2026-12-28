import { activeUserWhere } from "@/shared/lib/auth/account-status-where";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { USER_ROLES } from "@/shared/lib/auth/roles";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { canOpenModule } from "./module-access";

export interface DigestRecipient {
  email: string;
  lastSentAt: Date | null;
  context: OrgContext;
}

function memberContext(
  { organizationId, timezone }: OrganizationJobContext,
  { userId, role }: { userId: string; role: string },
): OrgContext {
  const { base, name } = resolveMemberRole(roleCatalog, role);
  return {
    userId,
    organizationId,
    orgRole: base,
    memberRole: name,
    userRole: USER_ROLES.USER,
    serviceMode: false,
    impersonatedBy: null,
    timezone,
  };
}

export async function digestRecipients(
  job: OrganizationJobContext,
  now: Date,
): Promise<DigestRecipient[]> {
  const { organizationId } = job;
  const [members, settings] = await Promise.all([
    prisma.member.findMany({
      where: { organizationId, user: activeUserWhere(now) },
      select: { userId: true, role: true, user: { select: { email: true } } },
      orderBy: { id: "asc" },
    }),
    prisma.workflowMailSetting.findMany({
      where: { organizationId },
      select: { userId: true, enabled: true, lastSentAt: true },
    }),
  ]);
  const settingOf = new Map(
    settings.map((setting) => [setting.userId, setting]),
  );
  return members
    .filter(({ userId }) => settingOf.get(userId)?.enabled !== false)
    .map((member) => ({
      email: member.user.email,
      lastSentAt: settingOf.get(member.userId)?.lastSentAt ?? null,
      context: memberContext(job, member),
    }))
    .filter(({ context }) => canOpenModule(context, "workflows"));
}
