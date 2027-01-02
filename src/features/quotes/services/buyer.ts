import {
  requireCompany,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { Buyer } from "../contracts/buyer.schemas";
import type { QuoteClient, QuoteContext } from "./quote-client";

export async function buyerOf(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: { companyId: string; personId: string | null },
): Promise<Buyer> {
  const { name, identifierValue, street, postalCode, city, country } =
    await requireCompany(tx, context, companyId);
  const person =
    personId === null
      ? null
      : await requirePersonOfCompany(tx, context, { personId, companyId });
  return {
    name,
    identifierValue,
    street,
    postalCode,
    city,
    country,
    person: person && { name: person.name, email: person.email },
  };
}
