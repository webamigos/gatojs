import { useLocale, useTranslations } from "next-intl";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ValueFormat } from "../contracts/value-format";
import { formatValue } from "../format-value";
import type { ChartSeries } from "../plotted-series";
import { stepTitle } from "../step-texts";
import type { Step } from "../steps";

interface ChartTableProps {
  title: string;
  step: Step;
  days: readonly string[];
  series: readonly ChartSeries[];
  format: ValueFormat;
}

export function ChartTable({
  title,
  step,
  days,
  series,
  format,
}: ChartTableProps) {
  const t = useTranslations("charts");
  const locale = useLocale();
  return (
    <Table>
      <TableCaption className="sr-only">{title}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">{t(`step-${step}`)}</TableHead>
          {series.map(({ key, label }) => (
            <TableHead key={key} scope="col" className="text-right">
              {label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {days.map((day, index) => (
          <TableRow key={day}>
            <TableHead scope="row" className="h-auto p-2 font-normal">
              {stepTitle(day, step, locale)}
            </TableHead>
            {series.map(({ key, values }) => {
              const value = values[index];
              return value === null ? (
                <TableCell
                  key={key}
                  className="text-right text-muted-foreground"
                >
                  {t("no-data")}
                </TableCell>
              ) : (
                <TableCell key={key} className="text-right tabular-nums">
                  {formatValue(value, format, locale)}
                </TableCell>
              );
            })}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
