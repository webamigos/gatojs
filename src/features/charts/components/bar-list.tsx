import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { barShares } from "../bar-shares";
import "../charts.css";
import type { ChartValue } from "../contracts/chart-value";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";

export interface BarListItem {
  key: string;
  label: string;
  value: ChartValue;
  href?: string;
}

export interface BarListProps {
  label: string;
  items: readonly BarListItem[];
  format: ValueFormat;
  max?: string | number;
  emptyText?: string;
}

function ItemName({ label, href }: Pick<BarListItem, "label" | "href">) {
  if (href === undefined) {
    return <span className="min-w-0 wrap-anywhere">{label}</span>;
  }
  return (
    <Link
      href={href}
      className="min-w-0 wrap-anywhere text-primary underline-offset-4 hover:underline"
    >
      {label}
    </Link>
  );
}

export function BarList({
  label,
  items,
  format,
  max,
  emptyText,
}: BarListProps) {
  const t = useTranslations("charts");
  const locale = useLocale();

  if (items.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {emptyText ?? t("no-data")}
      </p>
    );
  }

  const shares = barShares(
    items.map(({ value }) => value),
    max,
  );
  return (
    <ol aria-label={label} className="space-y-3 text-sm">
      {items.map(({ key, label: name, value, href }, index) => (
        <li key={key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-4">
            <ItemName label={name} href={href} />
            {value === null ? (
              <span className="shrink-0 text-muted-foreground">
                {t("no-data")}
              </span>
            ) : (
              <span className="shrink-0 font-medium tabular-nums">
                {formatValue(value, format, locale)}
              </span>
            )}
          </div>
          <div className="h-2">
            {shares[index] > 0 && (
              <div
                className="h-full min-w-0.5 rounded-r-sm bg-(--chart-1)"
                style={{ width: `${shares[index]}%` }}
              />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
