"use client";

import * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
  DayButton,
  DayPicker,
  type ChevronProps,
  type DayButtonProps,
} from "react-day-picker";

import {
  dateColumnToDay,
  dayNumberText,
  dayToDateColumn,
  firstWeekday,
  fullDayText,
  isCalendarDay,
  monthText,
  weekdayText,
} from "@/shared/lib/timezone";
import { cn } from "@/shared/lib/utils";
import { buttonVariants } from "@/components/ui/button-variants";

const FIRST_DAY = "0100-01-01";
const LAST_DAY = "9999-12-31";

const MONTH_BUTTON = cn(
  buttonVariants({ variant: "ghost", size: "icon" }),
  "aria-disabled:cursor-not-allowed aria-disabled:opacity-50 pointer-coarse:size-10",
);

const CLASS_NAMES = {
  root: "w-fit",
  months: "relative",
  nav: "absolute inset-x-0 top-0 flex justify-between",
  button_previous: MONTH_BUTTON,
  button_next: MONTH_BUTTON,
  month_caption:
    "flex h-8 items-center justify-center px-8 pointer-coarse:h-10 pointer-coarse:px-10",
  caption_label: "text-sm font-medium select-none",
  month_grid: "mt-1 border-collapse",
  weekday: "h-8 p-0 text-xs font-normal text-muted-foreground select-none",
  day: "p-0 pb-0.5",
};

function CalendarChevron({ orientation }: ChevronProps) {
  return orientation === "left" ? <ChevronLeftIcon /> : <ChevronRightIcon />;
}

function CalendarDayButton({ className, ...props }: DayButtonProps) {
  const { selected, today, outside, inRange } = props.modifiers;
  return (
    <DayButton
      {...props}
      aria-current={today ? "date" : undefined}
      data-in-range={inRange ? "" : undefined}
      className={cn(
        className,
        buttonVariants({
          variant: selected ? "default" : "ghost",
          size: "icon",
        }),
        "relative font-normal focus-visible:z-10 pointer-coarse:size-10",
        inRange && !selected && "bg-accent text-accent-foreground",
        outside && !selected && "text-muted-foreground",
        today && "font-bold underline underline-offset-4",
      )}
    />
  );
}

const COMPONENTS = { Chevron: CalendarChevron, DayButton: CalendarDayButton };

function daysOfRange({ from, to }: { from: string; to: string }) {
  return isCalendarDay(from) && isCalendarDay(to) && from <= to
    ? { from: dayToDateColumn(from), to: dayToDateColumn(to) }
    : undefined;
}

export interface CalendarProps {
  value: string | null;
  today: string;
  locale: string;
  min?: string;
  max?: string;
  range?: { from: string; to: string };
  previousMonthLabel: string;
  nextMonthLabel: string;
  onChoose: (day: string) => void;
  autoFocus?: boolean;
  className?: string;
}

export function Calendar({
  value,
  today,
  locale,
  min = FIRST_DAY,
  max = LAST_DAY,
  range,
  previousMonthLabel,
  nextMonthLabel,
  onChoose,
  autoFocus,
  className,
}: CalendarProps) {
  const first = dayToDateColumn(min);
  const last = dayToDateColumn(max);
  const monthOf = (date: Date) => monthText(dateColumnToDay(date), locale);

  return (
    <DayPicker
      mode="single"
      // WHY: without it a click on the chosen day clears the value.
      required
      timeZone="UTC"
      lang={locale}
      weekStartsOn={firstWeekday(locale)}
      showOutsideDays
      selected={value === null ? undefined : dayToDateColumn(value)}
      onSelect={(date) => onChoose(dateColumnToDay(date))}
      today={dayToDateColumn(today)}
      defaultMonth={dayToDateColumn(value ?? today)}
      startMonth={first}
      endMonth={last}
      disabled={[{ before: first }, { after: last }]}
      modifiers={{ inRange: range && daysOfRange(range) }}
      autoFocus={autoFocus}
      className={className}
      classNames={CLASS_NAMES}
      components={COMPONENTS}
      formatters={{
        formatCaption: monthOf,
        formatWeekdayName: (date) =>
          weekdayText(dateColumnToDay(date), locale, "narrow"),
        formatDay: (date) => dayNumberText(dateColumnToDay(date), locale),
      }}
      labels={{
        labelGrid: monthOf,
        labelWeekday: (date) =>
          weekdayText(dateColumnToDay(date), locale, "long"),
        labelDayButton: (date) => fullDayText(dateColumnToDay(date), locale),
        labelPrevious: () => previousMonthLabel,
        labelNext: () => nextMonthLabel,
      }}
    />
  );
}
