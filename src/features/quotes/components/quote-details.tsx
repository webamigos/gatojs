import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { formatCalendarDay } from "@/shared/lib/timezone";
import type { QuoteDetails } from "../contracts/quote.types";
import { itemNotes } from "./item-notes";
import { ItemView } from "./item-view";
import { SectionCard } from "./section-card";
import { TotalsList } from "./totals-list";



// WHY: a sent version shows the person it was sent to, also when the quote has another one now.


export function QuoteDetailsView({ quote }: { quote: QuoteDetails }) {
  throw new Error("not implemented");
}
