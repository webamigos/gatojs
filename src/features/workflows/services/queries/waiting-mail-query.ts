import "server-only";

import { gatoConfig, jobRuntimes } from "@/server-registry.generated";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import { isDigestSent } from "../digest-schedule";

export async function getWaitingMailQuery(): Promise<{
  enabled: boolean;
} | null> {
  const { organizationId, userId, serviceMode } =
    await requireModuleAccess("workflows");
  const hasJobRuntime = jobRuntimes.length > 0;
  if (serviceMode || !isDigestSent({ config: gatoConfig, hasJobRuntime })) {
    return null;
  }
  const setting = await prisma.workflowMailSetting.findFirst({
    where: { organizationId, userId },
    select: { enabled: true },
  });
  return { enabled: setting?.enabled ?? true };
}
