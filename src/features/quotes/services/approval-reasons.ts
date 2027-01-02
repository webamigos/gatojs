import { marginVerdicts, type MarginVerdict } from "@/features/catalog/api";
import { compareDecimals } from "@/shared/lib/numbers";
import {
  APPROVAL_REASONS,
  type ApprovalReason,
} from "../contracts/approval-reason";
import type { QuoteSettingsView } from "../contracts/quote.types";
import type { QuoteClient, QuoteContext } from "./quote-client";
import { readSettings } from "./settings";

export interface CheckedItem {
  variantId: string | null;
  listPrice: string | null;
  discountPercent: string;
  quantity: string;
  net: string;
}

type ApprovalRules = Pick<
  QuoteSettingsView,
  "approvalsOn" | "maxDiscountPercent"
>;

export function approvalReasons(
  items: readonly Pick<
    CheckedItem,
    "variantId" | "listPrice" | "discountPercent"
  >[],
  verdicts: readonly MarginVerdict[],
  { approvalsOn, maxDiscountPercent }: ApprovalRules,
): ApprovalReason[] {
  if (!approvalsOn) {
    return [];
  }
  const applies: Record<ApprovalReason, boolean> = {
    discount: items.some(
      ({ discountPercent }) =>
        compareDecimals(discountPercent, maxDiscountPercent) > 0,
    ),
    margin: verdicts.includes("below-minimum"),
    "margin-unknown": verdicts.includes("unknown"),
    "no-list-price": items.some(
      ({ variantId, listPrice }) => variantId !== null && listPrice === null,
    ),
  };
  return APPROVAL_REASONS.filter((reason) => applies[reason]);
}

export async function reasonsToApprove(
  db: QuoteClient,
  context: QuoteContext,
  currency: string,
  items: readonly CheckedItem[],
): Promise<ApprovalReason[]> {
  const settings = await readSettings(db, context);
  const verdicts = await marginVerdicts(db, context, {
    currency,
    lines: items,
  });
  return approvalReasons(items, verdicts, settings);
}
