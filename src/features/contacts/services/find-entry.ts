import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { companyScope } from "./company-scope";
import { canChangeEntry } from "./entry-rules";
import { personScope } from "./person-scope";
import { refusal } from "./refusal";

interface Party {
  archivedAt: Date | null;
}

async function partiesOf(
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

// WHY: an entry has no scope of its own. Who sees its company or its person reads the entry, and
// who sees both changes it: a form without the hidden one would drop it.
export async function findEntryToChange(
  tx: DataScopeClient,
  context: OrgContext,
  { id, version }: { id: string; version: string },
) {
  const { organizationId } = context;
  const entry = await tx.contactEntry.findFirst({
    where: { id, organizationId },
    select: {
      kind: true,
      text: true,
      occurredAt: true,
      companyId: true,
      personId: true,
      authorId: true,
      updatedAt: true,
    },
  });
  const parties = entry === null ? [] : await partiesOf(tx, context, entry);
  const isHidden = parties.includes(null);
  const isActive = parties.some((party) => party?.archivedAt === null);
  if (entry === null || isHidden || !isActive) {
    throw refusal("core.record-not-found");
  }
  if (!canChangeEntry(context, entry)) {
    throw refusal("core.denied");
  }
  if (recordVersion(entry.updatedAt) !== version) {
    throw refusal("core.record-changed");
  }
  return entry;
}
