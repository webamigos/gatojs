import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import {
  OPTIONS_TO_READ,
  toOptionPage,
  type OptionPage,
} from "@/shared/lib/options/option-page";
import { prisma } from "@/shared/lib/prisma";
import {
  PERSON_FIELDS,
  personName,
  personOrder,
  personSearchWhere,
} from "../person-fields";
import { personScope } from "../person-scope";

export async function searchPeopleQuery(
  search: string | undefined,
  companyId?: string,
): Promise<OptionPage> {
  const context = await requirePermission("contacts.view");
  const { organizationId } = context;
  const people = await prisma.person.findMany({
    where: personScope.where(context, {
      ...(search === undefined ? {} : personSearchWhere(search)),
      ...(companyId === undefined
        ? {}
        : { companies: { some: { organizationId, companyId } } }),
      organizationId,
      archivedAt: null,
    }),
    select: { ...PERSON_FIELDS, id: true },
    orderBy: personOrder("asc"),
    take: OPTIONS_TO_READ,
  });
  return toOptionPage(
    people.map((person) => ({
      value: person.id,
      label: personName(person) ?? "",
    })),
  );
}
