import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { prisma } from "@/shared/lib/prisma";
import {
  entryKindSchema,
  listEntriesSchema,
  writeCursor,
  type EntryCursor,
} from "../../contracts/entry.schemas";
import type { EntryPage } from "../../contracts/entry.types";
import { companyScope } from "../company-scope";
import { canChangeEntry } from "../entry-rules";
import { personName } from "../person-fields";
import { personScope } from "../person-scope";

const PAGE_SIZE = 20;
const SEES_ENTRY = "who sees an entry also sees whom it is about";
const NO_ENTRIES: EntryPage = { entries: [], nextCursor: null };

// WHY: several entries can have the same time, so the id decides between them.
function olderThan(
  cursor: EntryCursor | undefined,
): Prisma.ContactEntryWhereInput {
  if (cursor === undefined) {
    return {};
  }
  const { occurredAt, id } = cursor;
  return {
    OR: [{ occurredAt: { lt: occurredAt } }, { occurredAt, id: { lt: id } }],
  };
}

export async function listEntriesQuery(input: unknown): Promise<EntryPage> {
  const context = await requirePermission("contacts.view");
  const { data } = listEntriesSchema.safeParse(input);
  if (data === undefined) {
    return NO_ENTRIES;
  }
  const { organizationId } = context;
  const visible = { organizationId, archivedAt: anyArchiveState };
  const about =
    "companyId" in data
      ? {
          companyId: data.companyId,
          company: companyScope.where(context, visible),
        }
      : {
          personId: data.personId,
          person: personScope.where(context, visible),
        };
  const rows = await prisma.contactEntry.findMany({
    where: { ...olderThan(data.cursor), ...about, organizationId },
    select: {
      id: true,
      updatedAt: true,
      kind: true,
      text: true,
      occurredAt: true,
      authorId: true,
      authorName: true,
      company: {
        select: { ...companyScope.every(SEES_ENTRY), id: true, name: true },
      },
      person: {
        select: {
          ...personScope.every(SEES_ENTRY),
          id: true,
          firstName: true,
          lastName: true,
        },
      },
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
  });
  const shown = rows.slice(0, PAGE_SIZE);
  const last = shown.at(-1);
  return {
    entries: shown.map(
      ({ updatedAt, kind, occurredAt, authorId, person, ...entry }) => ({
        ...entry,
        version: recordVersion(updatedAt),
        kind: entryKindSchema.parse(kind),
        occurredAt: occurredAt.toISOString(),
        canChange: canChangeEntry(context, { authorId }),
        person: person && { id: person.id, name: personName(person) ?? "" },
      }),
    ),
    nextCursor:
      rows.length > PAGE_SIZE && last !== undefined ? writeCursor(last) : null,
  };
}
