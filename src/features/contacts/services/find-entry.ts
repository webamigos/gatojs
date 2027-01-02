import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { companyScope } from "./company-scope";
import { canChangeEntry } from "./entry-rules";
import { personScope } from "./person-scope";
import { refusal } from "./refusal";

// WHY: an entry has no scope of its own. Who sees its company or its person sees the entry.
export async function findEntryToChange(
  tx: DataScopeClient,
  context: OrgContext,
  { id, version }: { id: string; version: string },
) {
  const { organizationId } = context;
  const active = { organizationId, archivedAt: null };
  const entry = await tx.contactEntry.findFirst({
    where: {
      id,
      organizationId,
      OR: [
        { company: companyScope.where(context, active) },
        { person: personScope.where(context, active) },
      ],
    },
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
  if (entry === null) {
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
