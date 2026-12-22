"use client";

import { useLocale } from "next-intl";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";

export function OrganizationTime({ date }: { date: Date }) {
  const locale = useLocale();
  const timeZone = useTimezone();
  return (
    <span className="text-sm whitespace-nowrap text-muted-foreground">
      {formatDateTime(date, { timeZone, locale })}
    </span>
  );
}
