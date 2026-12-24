"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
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
      <Select value={value ?? FILTER_ALL} onValueChange={onChange}>
        <SelectTrigger id="audit-log-action" className="w-full">
          <span className="min-w-0 truncate">
            {value ? actionLabel(value) : t("all")}
          </span>
        </SelectTrigger>
        <SelectContent className="w-auto max-w-(--available-width) min-w-(--anchor-width)">
          <SelectItem value={FILTER_ALL}>{t("all")}</SelectItem>
          {actions.map((action) => (
            <SelectItem key={action} value={action}>
              {actionLabel(action)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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
