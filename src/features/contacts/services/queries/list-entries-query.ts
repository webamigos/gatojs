import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { prisma } from "@/shared/lib/prisma";
import {
  entryKindSchema,
  listEntriesSchema,
  writeCursor,
  type EntryCursor,
} from "../../contracts/entry.schemas";
import type { EntryPage, EntryView } from "../../contracts/entry.types";
import { companyScope } from "../company-scope";
import { canChangeEntry } from "../entry-rules";
import { PERSON_NAME_FIELDS, personName } from "../person-fields";
import { personScope } from "../person-scope";

const PAGE_SIZE = 20;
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

interface PartyIds {
  companyId: string | null;
  personId: string | null;
}

function present(ids: (string | null)[]): string[] {
  return [...new Set(ids.filter((id) => id !== null))];
}

// WHY: who sees the person of an entry may not see its company, so the names have their own check.
async function visibleParties(context: OrgContext, rows: PartyIds[]) {
  const { organizationId } = context;
  const visible = { organizationId, archivedAt: anyArchiveState };
  const [companies, people] = await Promise.all([
    prisma.company.findMany({
      where: companyScope.where(context, {
        ...visible,
        id: { in: present(rows.map(({ companyId }) => companyId)) },
      }),
      select: { id: true, name: true },
    }),
    prisma.person.findMany({
      where: personScope.where(context, {
        ...visible,
        id: { in: present(rows.map(({ personId }) => personId)) },
      }),
      select: { ...PERSON_NAME_FIELDS, id: true },
    }),
  ]);
  const byId = (party: NonNullable<EntryView["company"]>) =>
    [party.id, party] as const;
  return {
    companies: new Map(companies.map(byId)),
    people: new Map(
      people.map(({ id, ...name }) =>
        byId({ id, name: personName(name) ?? "" }),
      ),
    ),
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
      companyId: true,
      personId: true,
    },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
  });
  const shown = rows.slice(0, PAGE_SIZE);
  const last = shown.at(-1);
  const { companies, people } = await visibleParties(context, shown);
  return {
    entries: shown.map(
      ({
        updatedAt,
        kind,
        occurredAt,
        authorId,
        companyId,
        personId,
        ...entry
      }) => {
        const company = companies.get(companyId ?? "") ?? null;
        const person = people.get(personId ?? "") ?? null;
        const seesAll =
          company?.id === (companyId ?? undefined) &&
          person?.id === (personId ?? undefined);
        return {
          ...entry,
          version: recordVersion(updatedAt),
          kind: entryKindSchema.parse(kind),
          occurredAt: occurredAt.toISOString(),
          canChange: seesAll && canChangeEntry(context, { authorId }),
          company,
          person,
        };
      },
    ),
    nextCursor:
      rows.length > PAGE_SIZE && last !== undefined ? writeCursor(last) : null,
  };
}
