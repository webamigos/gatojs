import { isId } from "@/shared/lib/ids";
import {
  lockQuote,
  refusal,
  type QuoteClient,
  type QuoteContext,
} from "./quote-client";
import { quoteScope } from "./quote-scope";

const NOT_FOUND = "core.record-not-found";

async function quoteOfVersion(
  tx: QuoteClient,
  context: QuoteContext,
  versionId: string,
): Promise<string> {
  const { organizationId } = context;
  const quote = isId(versionId)
    ? await tx.quote.findFirst({
        where: quoteScope.where(context, {
          organizationId,
          archivedAt: null,
          versions: { some: { id: versionId, organizationId } },
        }),
        select: { id: true },
      })
    : null;
  if (quote === null) {
    throw refusal(NOT_FOUND);
  }
  return quote.id;
}

export async function findDraft(
  tx: QuoteClient,
  context: QuoteContext,
  versionId: string,
) {
  const { organizationId } = context;
  const quoteId = await quoteOfVersion(tx, context, versionId);
  await lockQuote(tx, context, quoteId);
  const quote = await tx.quote.findFirst({
    where: quoteScope.where(context, {
      id: quoteId,
      organizationId,
      archivedAt: null,
    }),
    select: {
      id: true,
      number: true,
      companyId: true,
      personId: true,
      ownerId: true,
      currency: true,
      versions: {
        where: { organizationId },
        select: {
          id: true,
          versionNumber: true,
          status: true,
          gross: true,
          sentAt: true,
        },
      },
    },
  });
  const version = quote?.versions.find(({ id }) => id === versionId);
  if (!quote || !version) {
    throw refusal(NOT_FOUND);
  }
  if (version.status !== "draft") {
    throw refusal("quotes.not-a-draft");
  }
  const { versions, ...fields } = quote;
  return {
    versionNumber: version.versionNumber,
    gross: version.gross.toFixed(),
    quote: {
      ...fields,
      wasSent: versions.some(({ sentAt }) => sentAt !== null),
    },
  };
}
