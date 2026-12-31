"use client";

import { useId, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { FormError } from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/routing";
import { DayRangeField } from "@/shared/components/fields/day-range-field";
import type { DayRange } from "@/shared/lib/list/day-range";
import { cn } from "@/shared/lib/utils";
import { isTooLong, MAX_DAYS, type Period } from "../calendar-days";
import type { ChosenPeriod } from "../chosen-period";
import { PERIOD_CHOICES, type PeriodChoice } from "../contracts/period-choice";

export interface PeriodFilterProps {
  pathname: string;
  chosen: ChosenPeriod;
  children?: ReactNode;
}

function isSame(a: ChosenPeriod, b: ChosenPeriod): boolean {
  return a.choice === b.choice && a.from === b.from && a.to === b.to;
}

export function PeriodFilter({
  pathname,
  chosen,
  children,
}: PeriodFilterProps) {
  const t = useTranslations("charts");
  const id = useId();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [syncedChosen, setSyncedChosen] = useState(chosen);
  const [choice, setChoice] = useState<PeriodChoice>(chosen.choice);
  const [hasTooLongRange, setHasTooLongRange] = useState(false);

  if (!isSame(chosen, syncedChosen)) {
    setSyncedChosen(chosen);
    setChoice(chosen.choice);
    setHasTooLongRange(false);
  }

  function open(period: PeriodChoice, days?: Period) {
    const params = new URLSearchParams(searchParams);
    for (const name of ["from", "to", "page"]) {
      params.delete(name);
    }
    params.set("period", period);
    if (days) {
      params.set("from", days.from);
      params.set("to", days.to);
    }
    router.push(`${pathname}?${params}`);
  }

  function choose(next: PeriodChoice | null) {
    if (next === null) {
      return;
    }
    setChoice(next);
    setHasTooLongRange(false);
    if (next !== "custom") {
      open(next);
    }
  }

  function chooseDays({ from, to }: DayRange) {
    if (from === undefined || to === undefined) {
      setHasTooLongRange(false);
      return;
    }
    const days = { from, to };
    const isRefused = isTooLong(days);
    setHasTooLongRange(isRefused);
    if (!isRefused) {
      open("custom", days);
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end",
        choice === "custom" && "mb-5 gap-y-5",
      )}
    >
      <Select value={choice} onValueChange={choose}>
        <SelectTrigger
          aria-label={t("period")}
          className="w-full sm:w-44 pointer-coarse:data-[size=default]:h-10"
        >
          <span className="min-w-0 truncate">{t(`period-${choice}`)}</span>
        </SelectTrigger>
        <SelectContent>
          {PERIOD_CHOICES.map((option) => (
            <SelectItem key={option} value={option}>
              {t(`period-${option}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {choice === "custom" && (
        <div className="relative">
          <DayRangeField
            id={`${id}-days`}
            label={t("period-custom")}
            from={chosen.from}
            to={chosen.to}
            onChange={chooseDays}
            className="peer/days"
          />
          {hasTooLongRange && (
            <FormError
              role="alert"
              className="absolute inset-x-0 top-full mt-1 peer-has-data-[slot=form-error]/days:hidden"
            >
              {t("period-too-long", { days: `${MAX_DAYS}` })}
            </FormError>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
