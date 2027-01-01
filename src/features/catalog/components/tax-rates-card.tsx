"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ArchiveButton } from "@/shared/components/archive/archive-button";
import { formatPercent } from "@/shared/lib/numbers";
import type { TaxRateView } from "../contracts/catalog.types";
import { archiveTaxRateCommand } from "../services/commands/archive-tax-rate-command";
import { SectionCard } from "./section-card";
import { TaxRateDialog } from "./tax-rate-dialog";

interface TaxRatesCardProps {
  rates: readonly TaxRateView[];
  canEdit: boolean;
}

export function TaxRatesCard({ rates, canEdit }: TaxRatesCardProps) {
  const t = useTranslations("catalog");
  const locale = useLocale();
  const [opened, setOpened] = useState<{ rate?: TaxRateView } | null>(null);

  return (
    <SectionCard
      title={t("section-tax-rates")}
      action={
        canEdit && (
          <Button type="button" variant="outline" onClick={() => setOpened({})}>
            {t("tax-rate-add")}
          </Button>
        )
      }
    >
      {rates.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("tax-rates-empty")}</p>
      ) : (
        <ul className="divide-y" aria-label={t("section-tax-rates")}>
          {rates.map((rate) => (
            <li
              key={rate.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div className="min-w-0">
                <p className="font-medium wrap-anywhere">{rate.name}</p>
                <p className="text-sm text-muted-foreground">
                  {formatPercent(rate.percent, locale)}
                </p>
              </div>
              {canEdit && (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={t("change-of", { name: rate.name })}
                    onClick={() => setOpened({ rate })}
                  >
                    {t("change")}
                  </Button>
                  <ArchiveButton
                    action={archiveTaxRateCommand}
                    recordId={rate.id}
                    recordLabel={rate.name}
                    description={t("tax-rate-archive-effect")}
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {opened !== null && (
        <TaxRateDialog rate={opened.rate} onClose={() => setOpened(null)} />
      )}
    </SectionCard>
  );
}
