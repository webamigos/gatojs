import type { Request } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";

export async function getRequestQuery(id: string): Promise<Request | null> {
  const { organizationId } = await requireModuleAccess("requests");
  if (!isId(id)) {
    return null;
  }
  return prisma.request.findFirst({
    where: { id, organizationId, archivedAt: anyArchiveState },
  });
}
