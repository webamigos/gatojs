"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { databaseRows, refusalCount } from "../../../contracts/views/database";
import { useEntries } from "../../use-entries";
import { TabEmpty } from "../tab-empty";

const BADGE_VARIANT = {
  "possible-n-plus-one": "warning",
  slow: "warning",
  refused: "destructive",
  bypass: "info",
} as const;

export function DatabaseTab() {
  const t = useTranslations("database");
  const entries = useEntries();
  const rows = useMemo(() => databaseRows(entries), [entries]);
  const refused = useMemo(() => refusalCount(entries), [entries]);

  if (rows.length === 0) {
    return <TabEmpty>{t("empty")}</TabEmpty>;
  }

  return (
    <div className="flex flex-col gap-2">
      {refused > 0 ? (
        <div>
          <Badge variant="destructive">
            {t("refusedCount", { count: refused })}
          </Badge>
        </div>
      ) : null}
      <ul className="flex flex-col divide-y divide-border">
        {rows.map((row) => (
          <li
            key={row.seq}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5"
          >
            <span
              className={
                row.tone === "error"
                  ? "min-w-0 flex-1 break-all font-mono text-xs text-destructive"
                  : "min-w-0 flex-1 break-all font-mono text-xs text-foreground"
              }
            >
              {row.title}
            </span>
            {row.detail === null ? null : (
              <span className="text-xs text-muted-foreground">
                {row.detail}
              </span>
            )}
            {row.badges.map((badge) => (
              <Badge key={badge} variant={BADGE_VARIANT[badge]}>
                {t(`badge.${badge}`)}
              </Badge>
            ))}
            {row.duration === null ? null : (
              <span className="text-xs tabular-nums text-muted-foreground">
                {row.duration}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
