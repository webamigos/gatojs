"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FormError } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import type { DayRange } from "@/shared/lib/list/day-range";
import {
  calendarDayInTimeZone,
  isCalendarDay,
  typedDayExample,
} from "@/shared/lib/timezone";
import { cn } from "@/shared/lib/utils";
import { DayField } from "./day-field";

export interface DayRangeFieldProps {
  id: string;
  label: string;
  from: string | undefined;
  to: string | undefined;
  onChange: (range: DayRange) => void;
  className?: string;
}

type End = "from" | "to";
type Ends = Record<End, string>;
type Problem = "day" | "order";

const ENDS = [
  { end: "from", labelKey: "day-from" },
  { end: "to", labelKey: "day-to" },
] as const;

function isSame(a: Ends, b: Ends): boolean {
  return a.from === b.from && a.to === b.to;
}

function isWrongDay(text: string): boolean {
  return text !== "" && !isCalendarDay(text);
}

function isWrongOrder({ from, to }: Ends): boolean {
  return from !== "" && to !== "" && from > to;
}

function problemOf(ends: Ends): Problem | null {
  if (isWrongDay(ends.from) || isWrongDay(ends.to)) {
    return "day";
  }
  return isWrongOrder(ends) ? "order" : null;
}

function ProblemMessage({ problem }: { problem: Problem }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const today = calendarDayInTimeZone(new Date(), useTimezone());
  return problem === "order"
    ? t("day-range-order")
    : t("day-invalid", { example: typedDayExample(today, locale) });
}

export function DayRangeField({
  id,
  label,
  from = "",
  to = "",
  onChange,
  className,
}: DayRangeFieldProps) {
  const t = useTranslations("common");
  const page: Ends = { from, to };
  const [syncedPage, setSyncedPage] = useState(page);
  const [given, setGiven] = useState(page);
  const [current, setCurrent] = useState(page);

  if (!isSame(page, syncedPage)) {
    setSyncedPage(page);
    // WHY: a slow page gives back an end that the field already gave, and the other end may have
    // been changed since then.
    const isLate = ENDS.every(
      ({ end }) => page[end] === syncedPage[end] || page[end] === given[end],
    );
    if (!isLate) {
      setGiven(page);
      setCurrent(page);
    }
  }

  const problem = problemOf(current);
  const errorId = `${id}-error`;

  function change(end: End, value: string) {
    const next = { ...current, [end]: value };
    setCurrent(next);
    if (problemOf(next) === null && !isSame(next, given)) {
      setGiven(next);
      onChange({ from: next.from || undefined, to: next.to || undefined });
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "relative flex w-full flex-col gap-3 sm:w-auto sm:flex-row",
        className,
      )}
    >
      {ENDS.map(({ end, labelKey }) => {
        const isWrong = problem === "order" || isWrongDay(current[end]);
        return (
          <div key={end} className="flex w-full flex-col gap-1 sm:w-[150px]">
            <Label className="text-xs" htmlFor={`${id}-${end}`}>
              {t(labelKey)}
            </Label>
            <DayField
              id={`${id}-${end}`}
              value={current[end]}
              onChange={(value) => change(end, value)}
              range={current}
              aria-invalid={isWrong}
              aria-describedby={isWrong ? errorId : undefined}
            />
          </div>
        );
      })}
      {problem && (
        // WHY: the error appears on blur, so in the flow it would move a button that is being
        // clicked and the click would be lost. The row of filters leaves the space for it.
        <FormError
          id={errorId}
          className="pointer-events-none absolute inset-x-0 top-full mt-1"
        >
          <ProblemMessage problem={problem} />
        </FormError>
      )}
    </div>
  );
}
