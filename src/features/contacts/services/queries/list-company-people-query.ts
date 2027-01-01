import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { CompanyPersonRow } from "../../contracts/person.types";
import { companyScope } from "../company-scope";
import {
  PERSON_FIELDS,
  personFieldsOf,
  personName,
  personOrder,
} from "../person-fields";
import { personScope } from "../person-scope";

export async function listCompanyPeopleQuery(
  companyId: string,
): Promise<CompanyPersonRow[]> {
  const context = await requirePermission("contacts.view");
  if (!isId(companyId)) {
    return [];
  }
  const { organizationId } = context;
  const links = await prisma.companyPerson.findMany({
    where: {
      organizationId,
      companyId,
      company: companyScope.where(context, {
        organizationId,
        archivedAt: anyArchiveState,
      }),
      person: personScope.where(context, { organizationId, archivedAt: null }),
    },
    select: {
      jobTitle: true,
      company: { select: { primaryPersonId: true } },
      person: { select: { ...PERSON_FIELDS, id: true } },
    },
    orderBy: personOrder("asc").map((person) => ({ person })),
  });
  return links.map(({ jobTitle, company, person }) => {
    const { email, phone } = personFieldsOf(person);
    return {
      id: person.id,
      name: personName(person),
      email,
      phone,
      jobTitle,
      isPrimary: company.primaryPersonId === person.id,
    };
  });
}
