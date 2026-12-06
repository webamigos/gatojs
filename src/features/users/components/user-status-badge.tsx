"use client";

import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatDateTime } from "@/shared/lib/timezone";
import type { UserAccountListItem } from "../contracts/user-account.types";

export function UserStatusBadge({
  row,
  timeZone,
}: {
  row: UserAccountListItem;
  timeZone: string;
}) {
  const t = useTranslations("users");
  const locale = useLocale();

  if (!row.suspended) {
    return <Badge variant="success">{t("status-active")}</Badge>;
  }

  const until = row.banExpires
    ? t("status-suspended-until", {
        date: formatDateTime(new Date(row.banExpires), { timeZone, locale }),
      })
    : t("status-suspended-indefinitely");

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<Badge variant="destructive" />}>
          {t("status-suspended")}
        </TooltipTrigger>
        <TooltipContent>
          <p>{until}</p>
          {row.banReason && (
            <p>{t("status-reason", { reason: row.banReason })}</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
