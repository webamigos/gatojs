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
  const t = useTranslations("quotes");
  const locale = useLocale();
  return (
    <SectionCard title={t("section-versions")}>
      <ol className="divide-y">
        {versions.map(({ versionNumber, status, gross, validUntil }) => (
          <li
            key={versionNumber}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
          >
            <Link
              href={
                versionNumber === currentVersionNumber
                  ? `/quotes/${id}`
                  : `/quotes/${id}?version=${versionNumber}`
              }
              aria-current={
                versionNumber === current.versionNumber ? "page" : undefined
              }
              className="font-medium underline-offset-4 hover:underline aria-[current=page]:underline"
            >
              {t("version-number", { version: versionNumber })}
            </Link>
            <StatusBadge status={status} />
            <span className="text-sm text-muted-foreground">
              {t("version-valid-until", {
                date: formatCalendarDay(validUntil, locale),
              })}
            </span>
            <span className="ml-auto tabular-nums">
              {formatMoney(gross, currency, locale)}
            </span>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}
