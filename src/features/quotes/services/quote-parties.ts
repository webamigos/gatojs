import {
  requireCompany,
  requirePerson,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { QuoteValues } from "../contracts/quote.schemas";
import { DomainError } from "@/shared/utils/error-handling";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";

export type QuoteParties = Pick<
  QuoteValues,
  "companyId" | "personId" | "ownerId"
>;

async function assertMember(
  tx: QuoteClient,
  { organizationId }: QuoteContext,
  userId: string,
): Promise<void> {
  const member = await tx.member.findFirst({
    where: { organizationId, userId },
    select: { id: true },
  });
  if (member === null) {
    throw refusal("quotes.owner-not-member");
  }
}

async function requirePersonOfQuote(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: { companyId: string | null; personId: string },
): Promise<void> {
  if (companyId === null) {
    await requirePerson(tx, context, personId);
  } else {
    await requirePersonOfCompany(tx, context, { personId, companyId });
  }
}

// WHY: what was saved earlier is not checked again. A draft stays editable after its company is
// archived, its person unlinked or its salesperson gone.
export async function assertNewParties(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId, ownerId }: QuoteParties,
  saved?: QuoteParties,
): Promise<void> {
  const isNewCompany = companyId !== saved?.companyId;
  if (isNewCompany && companyId !== null) {
    await requireCompany(tx, context, companyId);
  }
  if (personId !== null && (isNewCompany || personId !== saved?.personId)) {
    await requirePersonOfQuote(tx, context, { personId, companyId });
  }
  if (ownerId !== null && ownerId !== saved?.ownerId) {
    await assertMember(tx, context, ownerId);
  }
}

const PERSON_IS_GONE: readonly (string | undefined)[] = [
  "contacts.person-not-found",
  "contacts.person-erased",
  "contacts.person-not-linked",
];

type Customer = Pick<QuoteParties, "companyId" | "personId">;

async function reasonPersonIsGone(
  tx: QuoteClient,
  context: QuoteContext,
  person: { companyId: string | null; personId: string },
): Promise<DomainError | null> {
  try {
    await requirePersonOfQuote(tx, context, person);
    return null;
  } catch (error) {
    if (error instanceof DomainError && PERSON_IS_GONE.includes(error.code)) {
      return error;
    }
    throw error;
  }
}

// WHY: a private customer may be in the archive, like a company, but not without personal data.
export async function assertCustomer(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: Customer,
): Promise<void> {
  if (companyId !== null) {
    return;
  }
  if (personId === null) {
    throw refusal("quotes.buyer-missing");
  }
  const reason = await reasonPersonIsGone(tx, context, { companyId, personId });
  if (reason?.code === "contacts.person-erased") {
    throw reason;
  }
}

export async function personOfNewVersion(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: Customer,
): Promise<string | null> {
  if (companyId === null) {
    await assertCustomer(tx, context, { companyId, personId });
    return personId;
  }
  if (personId === null) {
    return null;
  }
  const reason = await reasonPersonIsGone(tx, context, { companyId, personId });
  return reason === null ? personId : null;
}
