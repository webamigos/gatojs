import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { companyScope } from "./company-scope";
import { personScope } from "./person-scope";

interface Party {
  archivedAt: Date | null;
}

export async function partiesOf(
  tx: DataScopeClient,
  context: OrgContext,
  {
    companyId,
    personId,
  }: { companyId: string | null; personId: string | null },
): Promise<(Party | null)[]> {
  const { organizationId } = context;
  const visible = { organizationId, archivedAt: anyArchiveState };
  const select = { archivedAt: true };
  const parties: (Party | null)[] = [];
  if (companyId !== null) {
    const where = companyScope.where(context, { ...visible, id: companyId });
    parties.push(await tx.company.findFirst({ where, select }));
  }
  if (personId !== null) {
    const where = personScope.where(context, { ...visible, id: personId });
    parties.push(await tx.person.findFirst({ where, select }));
  }
  return parties;
}
