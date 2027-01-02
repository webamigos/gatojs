import { applyTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import { quoteWorkflow } from "../quote-workflow";
import { buyerOf } from "./buyer";
import { findVersion, type FoundVersion } from "./find-version";
import { refusal, type QuoteClient } from "./quote-client";
import { createQuoteLink, type QuoteLink } from "./quote-link";

export interface SentVersion {
  found: FoundVersion;
  change: StatusTransition;
  link: QuoteLink;
}

export function isAfterLastDay(validUntil: Date, timezone: string): boolean {
  return (
    dateColumnToDay(validUntil) < calendarDayInTimeZone(new Date(), timezone)
  );
}

export async function sendVersion(
  tx: QuoteClient,
  context: OrgContext,
  { versionId, version }: { versionId: string; version: string },
): Promise<SentVersion> {
  const found = await findVersion(tx, context, versionId);
  if (found.status !== "approved") {
    throw refusal("workflows.status-changed");
  }
  if (recordVersion(found.updatedAt) !== version) {
    throw refusal("core.record-changed");
  }
  if (isAfterLastDay(found.validUntil, context.timezone)) {
    throw refusal("quotes.validity-ended");
  }
  const buyer = await buyerOf(tx, context, found.quote);
  const change = await applyTransition(tx, quoteWorkflow, context, {
    recordId: versionId,
    transition: "send",
    from: "approved",
  });
  await tx.quoteVersion.updateMany({
    where: { id: versionId, organizationId: context.organizationId },
    data: { buyer, sentAt: new Date() },
  });
  return { found, change, link: await createQuoteLink(tx, context, found) };
}
