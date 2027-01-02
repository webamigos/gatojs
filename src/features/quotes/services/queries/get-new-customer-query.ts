import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { toRecord } from "@/shared/lib/list/list-params";
import { prisma } from "@/shared/lib/prisma";
import type { NewCustomer } from "../../contracts/quote.types";
import { nameOfPerson } from "../customer";

function readId(value: unknown): string | null {
  return typeof value === "string" && isId(value) ? value : null;
}

// WHY: the ids come from a link, so a wrong one gives an empty form and never an error.
export async function getNewCustomerQuery(
  input: unknown,
): Promise<NewCustomer | null> {
  const context = await requirePermission("quotes.edit");
  const { organizationId } = context;
  const typed = toRecord(input);
  const companyId = readId(typed.companyId);
  const personId = readId(typed.personId);
  const isForCompany = typed.companyId !== undefined;
  const [company, person] = await Promise.all([
    companyId === null
      ? null
      : prisma.company.findFirst({
          where: companyScope.where(context, {
            id: companyId,
            organizationId,
            archivedAt: null,
          }),
          select: { id: true, name: true },
        }),
    personId === null
      ? null
      : prisma.person.findFirst({
          where: personScope.where(context, {
            id: personId,
            organizationId,
            archivedAt: null,
            ...(companyId !== null && {
              companies: { some: { organizationId, companyId } },
            }),
          }),
          select: { id: true, firstName: true, lastName: true },
        }),
  ]);
  if (isForCompany ? company === null : person === null) {
    return null;
  }
  return {
    company,
    person: person && { id: person.id, name: nameOfPerson(person) },
  };
}
