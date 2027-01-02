import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { PersonDetails } from "../../contracts/person.types";
import { companyScope } from "../company-scope";
import { PERSON_FIELDS, personFieldsOf, personName } from "../person-fields";
import { personScope } from "../person-scope";

export async function getPersonQuery(
  id: string,
): Promise<PersonDetails | null> {
  const context = await requirePermission("contacts.view");
  if (!isId(id)) {
    return null;
  }
  const { organizationId } = context;
  const found = await prisma.person.findFirst({
    where: personScope.where(context, {
      organizationId,
      id,
      archivedAt: anyArchiveState,
    }),
    select: {
      ...PERSON_FIELDS,
      updatedAt: true,
      archivedAt: true,
      erasedAt: true,
      _count: { select: { entries: { where: { organizationId } } } },
      companies: {
        where: {
          organizationId,
          company: companyScope.where(context, {
            organizationId,
            archivedAt: null,
          }),
        },
        select: {
          jobTitle: true,
          company: { select: { id: true, name: true, primaryPersonId: true } },
        },
        orderBy: [{ company: { name: "asc" } }, { id: "asc" }],
      },
    },
  });
  if (found === null) {
    return null;
  }
  const { updatedAt, archivedAt, erasedAt, companies } = found;
  return {
    ...personFieldsOf(found),
    id,
    version: recordVersion(updatedAt),
    name: personName(found),
    archivedAt,
    erasedAt,
    entryCount: found._count.entries,
    companies: companies.map(({ jobTitle, company }) => ({
      id: company.id,
      name: company.name,
      jobTitle,
      isPrimary: company.primaryPersonId === id,
    })),
  };
}
