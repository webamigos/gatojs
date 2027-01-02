import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { ReadPerson } from "../../contracts/contacts-for-ai.schemas";
import { getPersonQuery } from "./get-person-query";

export async function readPersonQuery({
  id,
}: {
  id: string;
}): Promise<ReadPerson> {
  await requirePermission("contacts.view");
  const person = await getPersonQuery(id);
  if (
    person === null ||
    person.archivedAt !== null ||
    person.erasedAt !== null
  ) {
    return { person: null };
  }
  return {
    person: {
      id: person.id,
      name: person.name,
      email: person.email,
      phone: person.phone,
      companies: person.companies.map((company) => ({
        id: company.id,
        name: company.name,
        jobTitle: company.jobTitle,
      })),
    },
  };
}
