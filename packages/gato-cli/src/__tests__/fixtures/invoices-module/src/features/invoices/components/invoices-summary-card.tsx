"use client";

import { useTranslations } from "next-intl";
import { overridable } from "@/shared/lib/modules/overridable";

export interface InvoicesSummaryCardProps {
  total: number;
}

export function InvoicesSummaryCardBase({ total }: InvoicesSummaryCardProps) {
  const t = useTranslations("invoices");
  return (
    <p className="text-muted-foreground text-sm">{t("summary", { total })}</p>
  );
}

export const InvoicesSummaryCard = overridable(
  "invoices.summary-card",
  InvoicesSummaryCardBase,
);
