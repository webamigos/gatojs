import { OPEN_STATUSES } from "../contracts/quote-status";
import {
  lockQuote,
  refusal,
  type QuoteClient,
  type QuoteContext,
} from "./quote-client";

export async function assertNothingOpen(
  tx: QuoteClient,
  context: QuoteContext,
  quoteId: string,
): Promise<void> {
  await lockQuote(tx, context, quoteId);
  const open = await tx.quoteVersion.count({
    where: {
      quoteId,
      organizationId: context.organizationId,
      status: { in: [...OPEN_STATUSES] },
    },
  });
  if (open > 0) {
    throw refusal("quotes.still-open");
  }
}
