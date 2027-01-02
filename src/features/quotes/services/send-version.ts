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
  throw new Error("not implemented");
}



export async function sendVersion(
  tx: QuoteClient,
  context: OrgContext,
  { versionId, version }: { versionId: string; version: string },
): Promise<SentVersion> {
  throw new Error("not implemented");
}
