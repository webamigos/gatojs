import { archivedOnly } from "@/shared/lib/archive/archive-state";
import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { DomainError } from "@/shared/utils/error-handling";
import { companyScope } from "./company-scope";

const INVALID_INPUT = "core.invalid-input";

// WHY: the company is archived already in this transaction, so it is never its own duplicate:
// the search for the better one reads only companies that are not archived.
export async function markDuplicate(
  tx: DataScopeClient,
  context: PersonContext,
  { recordId, duplicateOfId }: { recordId: string; duplicateOfId: string },
): Promise<void> {
  const { organizationId } = context;
  const better = await tx.company.findFirst({
    where: companyScope.where(context, {
      organizationId,
      id: duplicateOfId,
      archivedAt: null,
    }),
    select: { id: true },
  });
  if (better === null) {
    throw new DomainError(INVALID_INPUT, { code: INVALID_INPUT });
  }
  await tx.company.updateMany({
    where: { id: recordId, organizationId, archivedAt: archivedOnly },
    data: { duplicateOfId: better.id },
  });
}
