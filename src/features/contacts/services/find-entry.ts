import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { canChangeEntry } from "./entry-rules";
import { partiesOf } from "./parties";
import { refusal } from "./refusal";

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
