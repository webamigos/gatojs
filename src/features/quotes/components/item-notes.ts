import type { useTranslations } from "next-intl";
import { formatMoney } from "@/shared/lib/numbers";
import type { QuoteItemView } from "../contracts/quote.types";

export function itemNotes(
  t: ReturnType<typeof useTranslations<"quotes">>,
  { isAvailable, before }: Pick<QuoteItemView, "isAvailable" | "before">,
  { currency, locale }: { currency: string; locale: string },
): string[] {
  throw new Error("not implemented");
}
