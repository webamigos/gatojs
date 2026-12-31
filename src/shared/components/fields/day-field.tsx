"use client";

import { useEffect, useState, type ComponentType, type Ref } from "react";
import { CalendarIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { CalendarProps } from "@/components/ui/calendar";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import {
  calendarDayInTimeZone,
  enteredDay,
  isCalendarDay,
  shownDay,
} from "@/shared/lib/timezone";
import { cn } from "@/shared/lib/utils";
import { useTypedValue } from "./use-typed-value";

export interface DayFieldProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  min?: string;
  max?: string;
  range?: CalendarProps["range"];
  disabled?: boolean;
  readOnly?: boolean;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  "aria-label"?: string;
  "aria-required"?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

function realDay(day: string | undefined): string | undefined {
  return day !== undefined && isCalendarDay(day) ? day : undefined;
}

function LoadedCalendar({
  value,
  min,
  max,
  range,
  onChoose,
}: Pick<DayFieldProps, "value" | "min" | "max" | "range"> &
  Pick<CalendarProps, "onChoose">) {
  const t = useTranslations("common");
  const errors = useTranslations("errors");
  const locale = useLocale();
  const timezone = useTimezone();
  const [today] = useState(() => calendarDayInTimeZone(new Date(), timezone));
  const [Calendar, setCalendar] = useState<ComponentType<CalendarProps>>();
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    import("@/components/ui/calendar").then(
      (loaded) => setCalendar(() => loaded.Calendar),
      () => setHasFailed(true),
    );
  }, []);

  if (hasFailed) {
    return <p role="alert">{errors("connection")}</p>;
  }
  if (!Calendar) {
    return (
      <div className="h-60 w-56 pointer-coarse:h-72 pointer-coarse:w-70" />
    );
  }
  return (
    <Calendar
      value={realDay(value) ?? null}
      today={today}
      locale={locale}
      min={realDay(min)}
      max={realDay(max)}
      range={range}
      previousMonthLabel={t("day-previous-month")}
      nextMonthLabel={t("day-next-month")}
      onChoose={onChoose}
      autoFocus
    />
  );
}

export function DayField({
  name,
  value,
  onChange,
  onBlur,
  min,
  max,
  range,
  disabled = false,
  readOnly = false,
  className,
  ...inputProps
}: DayFieldProps) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const {
    current,
    give,
    inputProps: typedProps,
  } = useTypedValue({
    value,
    onChange,
    onBlur,
    show: (day) => shownDay(day, locale),
    read: (text) => enteredDay(text, locale),
  });

  if ((disabled || readOnly) && open) {
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <InputGroup
        className={cn("bg-card shadow-xs pointer-coarse:h-10", className)}
      >
        <InputGroupInput
          {...inputProps}
          {...typedProps}
          type="text"
          autoComplete="off"
          className="pointer-coarse:h-full"
          disabled={disabled}
          readOnly={readOnly}
        />
        {name && (
          <input
            type="hidden"
            name={name}
            value={current}
            disabled={disabled}
          />
        )}
        {!readOnly && (
          <InputGroupAddon
            align="inline-end"
            className="pointer-coarse:p-0 pointer-coarse:has-[>button]:mr-0"
          >
            <PopoverTrigger
              render={<InputGroupButton size="icon-xs" />}
              disabled={disabled}
              aria-label={t("day-open-calendar")}
              className="pointer-coarse:size-10"
            >
              <CalendarIcon />
            </PopoverTrigger>
          </InputGroupAddon>
        )}
      </InputGroup>
      <PopoverContent
        align="end"
        initialFocus={false}
        aria-label={t("day-calendar")}
        className="w-auto p-2"
      >
        <LoadedCalendar
          value={current}
          min={min}
          max={max}
          range={range}
          onChoose={(day) => {
            setOpen(false);
            give(day);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
