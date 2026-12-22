"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";

export const FILTER_ALL = "all";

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
    <div className="w-full space-y-1 sm:w-auto">
      <Label className="text-xs" htmlFor="audit-log-action">
        {t("filter-action")}
      </Label>
      <Select value={value ?? FILTER_ALL} onValueChange={onChange}>
        <SelectTrigger id="audit-log-action" className="w-full sm:w-[240px]">
          <span>{value ? actionLabel(value) : t("all")}</span>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={FILTER_ALL}>{t("all")}</SelectItem>
          {actions.map((action) => (
            <SelectItem key={action} value={action}>
              {actionLabel(action)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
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
      <div className="w-full space-y-1 sm:w-auto">
        <Label className="text-xs" htmlFor="audit-log-from">
          {t("filter-from")}
        </Label>
        <Input
          id="audit-log-from"
          type="date"
          value={from ?? ""}
          onChange={(event) => onChange("from", event.target.value)}
        />
      </div>
      <div className="w-full space-y-1 sm:w-auto">
        <Label className="text-xs" htmlFor="audit-log-to">
          {t("filter-to")}
        </Label>
        <Input
          id="audit-log-to"
          type="date"
          value={to ?? ""}
          onChange={(event) => onChange("to", event.target.value)}
        />
      </div>
    </>
  );
}
