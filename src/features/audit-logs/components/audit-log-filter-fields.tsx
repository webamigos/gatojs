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

function dateInputValue(date: Date | undefined, raw: string | null): string {
  // WHY: the filter date is local midnight in the server zone; the browser
  // zone may differ, so the input shows the validated day from the URL.
  return date && raw ? raw : "";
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
    <div className="w-full space-y-1 sm:w-auto">
      <Label className="text-xs">{t("filter-action")}</Label>
      <Select value={value ?? FILTER_ALL} onValueChange={onChange}>
        <SelectTrigger className="w-full sm:w-[240px]">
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
  from: Date | undefined;
  to: Date | undefined;
  searchParams: { get: (key: string) => string | null };
  onChange: (key: "from" | "to", value: string) => void;
}

export function DateRangeFilterFields({
  from,
  to,
  searchParams,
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
          value={dateInputValue(from, searchParams.get("from"))}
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
          value={dateInputValue(to, searchParams.get("to"))}
          onChange={(event) => onChange("to", event.target.value)}
        />
      </div>
    </>
  );
}
