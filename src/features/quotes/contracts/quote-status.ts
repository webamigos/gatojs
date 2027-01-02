import { z } from "zod";

export const QUOTE_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "sent",
  "accepted",
  "rejected",
  "expired",
  "superseded",
] as const;

export const statusSchema = z.enum(QUOTE_STATUSES);

export type QuoteStatus = z.infer<typeof statusSchema>;

// WHY: somebody still works on these versions or waits for an answer, so their quote must not
// leave the list.
export const OPEN_STATUSES = ["pending_approval", "approved", "sent"] as const;

// WHY: the last valid day says nothing more about a quote with an answer or an outdated one.
export const STATUSES_WITH_END = ["draft", ...OPEN_STATUSES] as const;

export const STATUS_BADGES = {
  draft: "outline",
  pending_approval: "warning",
  approved: "secondary",
  sent: "secondary",
  accepted: "success",
  rejected: "destructive",
  expired: "outline",
  superseded: "outline",
} as const satisfies Record<QuoteStatus, string>;

export function isOpen(status: QuoteStatus): boolean {
  return OPEN_STATUSES.some((open) => open === status);
}
