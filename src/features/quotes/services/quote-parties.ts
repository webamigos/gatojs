import {
  requireCompany,
  requirePersonOfCompany,
} from "@/features/contacts/api";
import type { QuoteValues } from "../contracts/quote.schemas";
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
