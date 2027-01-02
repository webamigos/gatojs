import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import { can } from "@/shared/lib/auth/permissions";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { ContactMatch } from "../../contracts/inquiry.types";
import { nameOfPerson } from "../person-name";

const MATCHES_MAX = 10;

export async function listContactMatchesQuery(
  email: string,
): Promise<ContactMatch[]> {
  const context = await requirePermission("inquiries.edit");
  if (!can(context, "contacts.edit")) {
    return [];
  }
  const { organizationId } = context;
  const people = await prisma.person.findMany({
    where: personScope.where(context, {
      organizationId,
      email: email.toLowerCase(),
      archivedAt: null,
    }),
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    take: MATCHES_MAX,
    select: {
      id: true,
      firstName: true,
      lastName: true,
      companies: {
        where: {
          organizationId,
          company: companyScope.where(context, {
            organizationId,
            archivedAt: null,
          }),
        },
        orderBy: { company: { name: "asc" } },
        select: { company: { select: { id: true, name: true } } },
      },
    },
  });
  return people.flatMap(({ id, companies, ...names }): ContactMatch[] => {
    const person = {
      personId: id,
      personName: nameOfPerson(names),
    };
    return companies.length === 0
      ? [{ ...person, company: null }]
      : companies.map(({ company }) => ({ ...person, company }));
  });
}
