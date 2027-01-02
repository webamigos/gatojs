import {
  requireCompany,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { QuoteValues } from "../contracts/quote.schemas";
import { DomainError } from "@/shared/utils/error-handling";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";

export type QuoteParties = Pick<
  QuoteValues,
  "companyId" | "personId" | "ownerId"
>;



// WHY: what was saved earlier is not checked again. A draft stays editable after its company is
// archived, its person unlinked or its salesperson gone.
export async function assertNewParties(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId, ownerId }: QuoteParties,
  saved?: QuoteParties,
): Promise<void> {
  throw new Error("not implemented");
}

const PERSON_IS_GONE: readonly (string | undefined)[] = [
  "contacts.person-not-found",
  "contacts.person-erased",
  "contacts.person-not-linked",
];

export async function personStillThere(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: Pick<QuoteParties, "companyId" | "personId">,
): Promise<string | null> {
  throw new Error("not implemented");
}
