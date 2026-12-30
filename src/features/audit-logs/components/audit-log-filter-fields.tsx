"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";
import {
  DayRangeField,
  type DayRangeFieldProps,
} from "@/shared/components/fields/day-range-field";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { cn } from "@/shared/lib/utils";

interface FilterFieldProps {
  label: string;
  htmlFor?: string;
  className: string;
  children: ReactNode;
}

export function FilterField({
  label,
  htmlFor,
  className,
  children,
}: FilterFieldProps) {
  return (
    <div className={cn("flex w-full flex-col gap-1", className)}>
      <Label className="text-xs" htmlFor={htmlFor}>
        {label}
      </Label>
      {children}
    </div>
  );
}

interface ActionFilterFieldProps {
  value: string | undefined;
  actions: readonly string[];
  actionLabel: (action: string) => string;
  onChange: (value: string | null) => void;
}

export function ActionFilterField({
  value,
  actions,
  actionLabel,
  onChange,
}: ActionFilterFieldProps) {
  const t = useTranslations("audit-logs");
  return (
    <FilterField
      label={t("filter-action")}
      htmlFor="audit-log-action"
      className="sm:w-[180px]"
    >
      <SearchableSelect
        id="audit-log-action"
        value={value ?? null}
        onChange={onChange}
        options={actions.map((action) => ({
          value: action,
          label: actionLabel(action),
        }))}
        selected={value ? { value, label: actionLabel(value) } : null}
        placeholder={t("all")}
      />
    </FilterField>
  );
}

type DateRangeFilterFieldsProps = Pick<
  DayRangeFieldProps,
  "from" | "to" | "onChange"
>;

export function DateRangeFilterFields(props: DateRangeFilterFieldsProps) {
  const t = useTranslations("audit-logs");
  return <DayRangeField id="audit-log" label={t("col-date")} {...props} />;
}
