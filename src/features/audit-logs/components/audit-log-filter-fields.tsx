"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/shared/components/fields/searchable-select";
import { FILTER_ALL } from "@/shared/hooks/use-list-url-params";
import { cn } from "@/shared/lib/utils";

export { FILTER_ALL };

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

interface DateRangeFilterFieldsProps {
  from: string | undefined;
  to: string | undefined;
  onChange: (key: "from" | "to", value: string) => void;
}

export function DateRangeFilterFields({
  from,
  to,
  onChange,
}: DateRangeFilterFieldsProps) {
  const t = useTranslations("audit-logs");
  return (
    <>
      <FilterField
        label={t("filter-from")}
        htmlFor="audit-log-from"
        className="sm:w-[140px]"
      >
        <Input
          id="audit-log-from"
          type="date"
          value={from ?? ""}
          onChange={(event) => onChange("from", event.target.value)}
        />
      </FilterField>
      <FilterField
        label={t("filter-to")}
        htmlFor="audit-log-to"
        className="sm:w-[140px]"
      >
        <Input
          id="audit-log-to"
          type="date"
          value={to ?? ""}
          onChange={(event) => onChange("to", event.target.value)}
        />
      </FilterField>
    </>
  );
}
