import {
  requireCompany,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { Buyer } from "../contracts/buyer.schemas";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";

export async function buyerOf(
  tx: QuoteClient,
  context: QuoteContext,
  {
    companyId,
    personId,
  }: { companyId: string | null; personId: string | null },
): Promise<Buyer> {
  if (companyId === null) {
    throw refusal("quotes.buyer-missing");
  }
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
