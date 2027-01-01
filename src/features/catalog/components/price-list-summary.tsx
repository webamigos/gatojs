import { TriangleAlert } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import type { PriceListDetails } from "../contracts/price.types";
import { SectionCard } from "./section-card";
import { usePeriodText } from "./use-period-text";

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted p-4 text-sm">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 wrap-anywhere">{children}</p>
    </div>
  );
}

export function PriceListSummary({ list }: { list: PriceListDetails }) {
  const t = useTranslations("catalog");
  const periodText = usePeriodText(useLocale());
  const { currency, forEveryone, groups, sameStart } = list;
  const audience = [
    ...(forEveryone ? [t("for-everyone")] : []),
    ...groups.map(({ name }) => name),
  ];
  const rows = [
    [t("col-currency"), currency],
    [t("col-audience"), audience.join(", ") || t("for-nobody")],
    [t("col-period"), periodText(list)],
  ] as const;
  return (
    <div className="space-y-4">
      {audience.length === 0 && <Warning>{t("for-nobody-warning")}</Warning>}
      {sameStart.map(({ id, name }) => (
        <Warning key={id}>
          {t.rich("same-start-warning", {
            name,
            list: (text) => (
              <Link
                href={`/catalog/price-lists/${id}`}
                className="underline underline-offset-4"
              >
                {text}
              </Link>
            ),
          })}
        </Warning>
      ))}
      <SectionCard title={t("section-price-list")}>
        <dl className="grid gap-4 sm:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label} className="min-w-0 space-y-1">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </SectionCard>
    </div>
  );
}
