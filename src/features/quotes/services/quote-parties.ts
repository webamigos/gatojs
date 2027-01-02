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

// WHY: what was saved earlier is not checked again. A draft stays editable after its company is
// archived, its person unlinked or its salesperson gone.
export async function assertNewParties(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId, ownerId }: QuoteParties,
  saved?: QuoteParties,
): Promise<void> {
  const isNewCompany = companyId !== saved?.companyId;
  if (isNewCompany) {
    await requireCompany(tx, context, companyId);
  }
  if (personId !== null && (isNewCompany || personId !== saved?.personId)) {
    await requirePersonOfCompany(tx, context, { personId, companyId });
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

export async function personStillThere(
  tx: QuoteClient,
  context: QuoteContext,
  { companyId, personId }: Pick<QuoteParties, "companyId" | "personId">,
): Promise<string | null> {
  if (personId === null) {
    return null;
  }
  try {
    await requirePersonOfCompany(tx, context, { personId, companyId });
    return personId;
  } catch (error) {
    if (error instanceof DomainError && PERSON_IS_GONE.includes(error.code)) {
      return null;
    }
    throw error;
  }
}
