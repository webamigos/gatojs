import type { Prisma } from "@/generated/prisma/client";
import { containsText } from "@/shared/lib/list/search-text";
import type { QuoteCustomer } from "../contracts/quote.types";

interface PersonNames {
  firstName: string | null;
  lastName: string | null;
}

export function nameOfPerson({ firstName, lastName }: PersonNames): string {
  return [firstName, lastName].filter(Boolean).join(" ");
}

export function customerOf({
  company,
  person,
}: {
  company: { name: string } | null;
  person: PersonNames | null;
}): QuoteCustomer | null {
  if (company !== null) {
    return { kind: "company", name: company.name };
  }
  return person && { kind: "person", name: nameOfPerson(person) || null };
}

// WHY: a recipient at a company is not the customer, so a search by name does not find them.
export function privateCustomerWhere(search: string): Prisma.QuoteWhereInput {
  return {
    companyId: null,
    person: {
      AND: search.split(/\s+/).map((word) => ({
        OR: [
          { firstName: containsText(word) },
          { lastName: containsText(word) },
        ],
      })),
    },
  };
}
