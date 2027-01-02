import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { EntryKind } from "../contracts/entry.types";

interface NewEntry {
  kind: EntryKind;
  text: string;
  occurredAt: Date;
  companyId: string | null;
  personId: string | null;
}

// WHY: the caller has checked the company and the person, and holds the lock of the person.
export async function writeEntry(
  tx: DataScopeClient,
  { organizationId, userId }: OrgContext,
  entry: NewEntry,
): Promise<{ id: string }> {
  const author = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { name: true },
  });
  return tx.contactEntry.create({
    data: {
      ...entry,
      organizationId,
      authorId: userId,
      authorName: author.name,
    },
    select: { id: true },
  });
}
