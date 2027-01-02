import {
  requireCompany,
  requirePerson,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { Buyer } from "../contracts/buyer.schemas";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";

async function companyAsBuyer(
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
    kind: "company",
    name,
    identifierValue,
    street,
    postalCode,
    city,
    country,
    person: person && { name: person.name, email: person.email },
  };
}

async function personAsBuyer(
  tx: QuoteClient,
  context: QuoteContext,
  personId: string,
): Promise<Buyer> {
  const { name, street, postalCode, city, country } = await requirePerson(
    tx,
    context,
    personId,
  );
  return {
    kind: "person",
    name,
    identifierValue: null,
    street,
    postalCode,
    city,
    country,
    person: null,
  };
}

export async function buyerOf(
  tx: QuoteClient,
  context: QuoteContext,
  {
    companyId,
    personId,
  }: { companyId: string | null; personId: string | null },
): Promise<Buyer> {
  if (companyId !== null) {
    return companyAsBuyer(tx, context, { companyId, personId });
  }
  if (personId === null) {
    throw refusal("quotes.buyer-missing");
  }
  return personAsBuyer(tx, context, personId);
}
