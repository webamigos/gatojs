"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/lib/utils";
import type { TotalsPreview } from "../contracts/quote.types";
import { SectionCard } from "./section-card";
import { TotalsList } from "./totals-list";

interface TotalsCardProps {
  totals: TotalsPreview["totals"];
  currency: string;
  code: string | undefined;
  isCounting: boolean;
  isConnectionLost: boolean;
  onRetry: () => void;
}

const REFUSALS = {
  "quotes.amount-too-large": "errors.amount-too-large",
  "catalog.invalid-quantity": "totals-wrong-quantity",
} as const;

function isKnownRefusal(code: string): code is keyof typeof REFUSALS {
  return code in REFUSALS;
}

export function TotalsCard({
  totals,
  currency,
  code,
  isCounting,
  isConnectionLost,
  onRetry,
}: TotalsCardProps) {
  const t = useTranslations("quotes");
  const te = useTranslations("errors");

  function problemText(): string | null {
    if (isConnectionLost) {
      return te("connection");
    }
    if (code === undefined) {
      return null;
    }
    return isKnownRefusal(code) ? t(REFUSALS[code]) : te("generic");
  }
  const problem = problemText();

  return (
    <SectionCard title={t("section-totals")}>
      <div aria-live="polite" aria-busy={isCounting} className="space-y-3">
        {totals && (
          <div className={cn(isCounting && "opacity-60")}>
            <TotalsList totals={totals} currency={currency} />
          </div>
        )}
        {totals === null && problem === null && (
          <p className="text-sm text-muted-foreground">
            {isCounting ? t("totals-counting") : t("totals-incomplete")}
          </p>
        )}
        {problem !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-destructive">{problem}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              {t("totals-retry")}
            </Button>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
