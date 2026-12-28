import { activeUserWhere } from "@/shared/lib/auth/account-status-where";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { memberContext } from "./member-context";
import { canOpenModule } from "./module-access";

export interface DigestRecipient {
  email: string;
  lastSentAt: Date | null;
  context: OrgContext;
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
