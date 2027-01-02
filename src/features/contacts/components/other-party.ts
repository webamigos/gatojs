import type { EntryParties } from "./entry-form-values";

interface Named {
  id: string;
  name: string;
}

export function otherParty(
  about: EntryParties,
  { company, person }: { company: Named | null; person: Named | null },
) {
  if ("companyId" in about) {
    return person && { href: `/contacts/people/${person.id}`, ...person };
  }
  return company && { href: `/contacts/companies/${company.id}`, ...company };
}
