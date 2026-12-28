import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";

export async function lastSentOf({
  userId,
  organizationId,
}: Pick<OrgContext, "userId" | "organizationId">): Promise<string | null> {
  const setting = await prisma.workflowMailSetting.findFirst({
    where: { userId, organizationId },
    select: { lastSentAt: true },
  });
  return setting?.lastSentAt?.toISOString() ?? null;
}

export async function saveSetting(
  { userId, organizationId }: Pick<OrgContext, "userId" | "organizationId">,
  setting: { enabled: boolean; lastSentAt?: string },
): Promise<void> {
  const data = {
    enabled: setting.enabled,
    lastSentAt: setting.lastSentAt ? new Date(setting.lastSentAt) : null,
  };
  await prisma.workflowMailSetting.upsert({
    where: {
      organizationId_userId: { organizationId, userId },
      organizationId,
    },
    create: { organizationId, userId, ...data },
    update: data,
  });
}
