import { useLocale, useTranslations } from "next-intl";
import { formatMoney } from "@/shared/lib/numbers";
import type { NamedRateTotal, QuoteSums } from "../contracts/quote.types";

interface TotalsListProps {
  totals: QuoteSums & { rates: readonly NamedRateTotal[] };
  currency: string;
}

export function TotalsList({ totals, currency }: TotalsListProps) {
  const t = useTranslations("quotes");
  const locale = useLocale();
  const money = (amount: string) => formatMoney(amount, currency, locale);
  const rows = [
    { key: "net", label: t("total-net"), amount: totals.net },
    ...totals.rates.map(({ taxRateId, taxRateName, net, tax }) => ({
      key: taxRateId,
      label: t("total-tax", { rate: taxRateName, net: money(net) }),
      amount: tax,
    })),
  ];
  return (
    <dl className="ml-auto w-full max-w-md space-y-2 text-sm">
      {rows.map(({ key, label, amount }) => (
        <div key={key} className="flex justify-between gap-4">
          <dt className="min-w-0 wrap-anywhere text-muted-foreground">
            {label}
          </dt>
          <dd className="whitespace-nowrap tabular-nums">{money(amount)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold">
        <dt>{t("total-gross")}</dt>
        <dd className="whitespace-nowrap tabular-nums">
          {money(totals.gross)}
        </dd>
      </div>
    </dl>
  );
}
