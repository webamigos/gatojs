import "server-only";

import { gatoConfig, jobRuntimes } from "@/server-registry.generated";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import { DIGEST_SCHEDULE, isRunning } from "../deadline-schedules";

export async function getWaitingMailQuery(): Promise<{
  enabled: boolean;
} | null> {
  const { organizationId, userId, serviceMode } =
    await requireModuleAccess("workflows");
  const hasJobRuntime = jobRuntimes.length > 0;
  const project = { config: gatoConfig, hasJobRuntime };
  if (serviceMode || !isRunning(DIGEST_SCHEDULE, project)) {
    return null;
  }
  const setting = await prisma.workflowMailSetting.findFirst({
    where: { organizationId, userId },
    select: { enabled: true },
  });
  return { enabled: setting?.enabled ?? true };
}
