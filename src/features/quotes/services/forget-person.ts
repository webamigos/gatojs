import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { prisma } from "@/shared/lib/prisma";
import { quoteScope } from "./quote-scope";

// WHY: a sent version is proof of an agreement and keeps its copy of the name, so its quote keeps
// the person too.
export async function forgetPerson({
  organizationId,
  personId,
}: {
  organizationId: string;
  personId: string;
}): Promise<void> {
  await prisma.quote.updateMany({
    where: {
      ...quoteScope.every("an erased person leaves every draft"),
      organizationId,
      personId,
      archivedAt: anyArchiveState,
      versions: { none: { organizationId, sentAt: { not: null } } },
    },
    data: { personId: null },
  });
}
