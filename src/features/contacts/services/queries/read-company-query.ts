import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { ReadCompany } from "../../contracts/contacts-for-ai.schemas";
import { getCompanyQuery } from "./get-company-query";
import { listCompanyPeopleQuery } from "./list-company-people-query";

export async function readCompanyQuery({
  id,
}: {
  id: string;
}): Promise<ReadCompany> {
  await requirePermission("contacts.view");
  const company = await getCompanyQuery(id);
  if (company === null || company.archivedAt !== null) {
    return { company: null };
  }
  const people = await listCompanyPeopleQuery(company.id);
  return {
    company: {
      id: company.id,
      name: company.name,
      number: company.identifierValue,
      street: company.street,
      postalCode: company.postalCode,
      city: company.city,
      country: company.country,
      email: company.email,
      phone: company.phone,
      website: company.website,
      groupName: company.group?.label ?? null,
      ownerName: company.owner?.label ?? null,
      people: people.map((person) => ({
        id: person.id,
        name: person.name,
        jobTitle: person.jobTitle,
      })),
    },
  };
}
