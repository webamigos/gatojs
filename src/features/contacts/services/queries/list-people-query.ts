import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import { readPersonListFilters } from "../../contracts/person-list.schemas";
import type { PersonRow } from "../../contracts/person.types";
import { companyScope } from "../company-scope";
import {
  PERSON_FIELDS,
  personFieldsOf,
  personName,
  personOrder,
  personSearchWhere,
} from "../person-fields";
import { personScope } from "../person-scope";

export async function listPeopleQuery(
  input: unknown,
): Promise<PaginatedResult<PersonRow>> {
  const context = await requirePermission("contacts.view");
  const { organizationId } = context;
  const { page, pageSize, search, archived, sortDir } =
    readPersonListFilters(input);
  const where = personScope.where(context, {
    ...(search === undefined ? {} : personSearchWhere(search)),
    organizationId,
    archivedAt: archived ? archivedOnly : null,
  });
  const select = {
    ...PERSON_FIELDS,
    id: true,
    companies: {
      where: {
        organizationId,
        company: companyScope.where(context, {
          organizationId,
          archivedAt: null,
        }),
      },
      select: { company: { select: { id: true, name: true } } },
      orderBy: [{ company: { name: "asc" } }, { id: "asc" }],
    },
  } satisfies Prisma.PersonSelect;
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.person.count({ where }),
        find: (window) =>
          prisma.person.findMany({
            ...window,
            where,
            orderBy: personOrder(sortDir),
            select,
          }),
      },
    ],
  });
  return {
    ...result,
    items: result.items.map(({ id, companies, ...person }) => {
      const { email, phone } = personFieldsOf(person);
      return {
        id,
        name: personName(person),
        email,
        phone,
        companies: companies.map(({ company }) => company),
      };
    }),
  };
}
