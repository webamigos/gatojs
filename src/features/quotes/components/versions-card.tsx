import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { formatMoney } from "@/shared/lib/numbers";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { QuoteDetails } from "../contracts/quote.types";
import { SectionCard } from "./section-card";
import { StatusBadge } from "./status-badge";

export function VersionsCard({
  quote: { id, currency, currentVersionNumber, versions, current },
}: {
  quote: QuoteDetails;
}) {
  throw new Error("not implemented");
}
