import { createShareLink } from "@/features/share-links/api";
import { dateColumnToDay, endOfDayInTimeZone } from "@/shared/lib/timezone";
import { QUOTE_TARGET } from "../contracts/shared-quote";
import { refusal, type QuoteClient, type QuoteContext } from "./quote-client";
import { readSettings } from "./settings";

const LONGEST_LINK_YEARS = 10;

export interface QuoteLink {
  id: string;
  url: string;
}

function endOfLink(
  validUntil: Date,
  daysAfterEnd: number,
  timezone: string,
): Date {
  const lastDay = new Date(validUntil);
  lastDay.setUTCDate(lastDay.getUTCDate() + daysAfterEnd);
  return endOfDayInTimeZone(dateColumnToDay(lastDay), timezone);
}

export async function createQuoteLink(
  tx: QuoteClient,
  context: QuoteContext,
  { id, validUntil }: { id: string; validUntil: Date },
): Promise<QuoteLink> {
  const { linkDaysAfterEnd } = await readSettings(tx, context);
  const now = new Date();
  const latest = new Date(now);
  latest.setUTCFullYear(latest.getUTCFullYear() + LONGEST_LINK_YEARS);
  const end = endOfLink(validUntil, linkDaysAfterEnd, context.timezone);
  if (end <= now) {
    throw refusal("quotes.validity-ended");
  }
  return createShareLink(tx, context, {
    target: QUOTE_TARGET,
    targetId: id,
    expiresAt: end < latest ? end : latest,
  });
}
