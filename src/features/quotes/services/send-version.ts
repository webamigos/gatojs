import { applyTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import { quoteWorkflow } from "../quote-workflow";
import { isReplaced } from "../contracts/quote-status";
import { buyerOf } from "./buyer";
import { findVersion, type FoundVersion } from "./find-version";
import { refusal, type QuoteClient } from "./quote-client";
import { createQuoteLink, type QuoteLink } from "./quote-link";

interface SupersededVersion {
  versionNumber: number;
  change: StatusTransition;
}

export interface SentVersion {
  found: FoundVersion;
  change: StatusTransition;
  link: QuoteLink;
  superseded: SupersededVersion[];
}

export function isAfterLastDay(validUntil: Date, timezone: string): boolean {
  return (
    dateColumnToDay(validUntil) < calendarDayInTimeZone(new Date(), timezone)
  );
}

async function supersedeOthers(
  tx: QuoteClient,
  context: OrgContext,
  { id: sentId, quote }: FoundVersion,
): Promise<SupersededVersion[]> {
  const superseded: SupersededVersion[] = [];
  for (const { id, versionNumber, status } of quote.versions) {
    if (id !== sentId && isReplaced(status)) {
      const change = await applyTransition(tx, quoteWorkflow, context, {
        recordId: id,
        transition: "supersede",
        from: status,
      });
      superseded.push({ versionNumber, change });
    }
  }
  return superseded;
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
  if (found.quote.versions.some(({ status }) => status === "accepted")) {
    throw refusal("quotes.already-accepted");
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
  const superseded = await supersedeOthers(tx, context, found);
  const link = await createQuoteLink(tx, context, found);
  return { found, change, superseded, link };
}
