"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_LOG_LEVEL,
  LOG_LEVELS,
  isLogLevel,
  logRows,
  type LogLevel,
} from "../../../contracts/views/logs";
import { useEntries } from "../../use-entries";
import { TabEmpty } from "../tab-empty";

const TONE_VARIANT = {
  default: "secondary",
  warning: "warning",
  error: "destructive",
} as const;

export function LogsTab() {
  const t = useTranslations("logs");
  const selectId = useId();
  const entries = useEntries("log");
  const [level, setLevel] = useState<LogLevel>(DEFAULT_LOG_LEVEL);
  const rows = useMemo(() => logRows(entries, level), [entries, level]);

  if (entries.length === 0) {
    return <TabEmpty>{t("empty")}</TabEmpty>;
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Label htmlFor={selectId} className="text-xs">
          {t("level")}
        </Label>
        <select
          id={selectId}
          value={level}
          onChange={(event) => {
            if (isLogLevel(event.target.value)) {
              setLevel(event.target.value);
            }
          }}
          className="h-7 rounded-md border border-input bg-transparent px-2 text-xs text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30"
        >
          {LOG_LEVELS.map((option) => (
            <option key={option} value={option}>
              {t(`thresholds.${option}`)}
            </option>
          ))}
        </select>
      </div>
      {rows.length === 0 ? (
        <TabEmpty>{t("noMatch")}</TabEmpty>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((row) => (
            <li key={row.seq} className="flex flex-col gap-0.5 py-1.5">
              <div className="flex items-center gap-2">
                <Badge variant={TONE_VARIANT[row.tone]}>
                  {t(`levelBadge.${row.level}`)}
                </Badge>
                <span className="min-w-0 break-words text-xs text-foreground">
                  {row.message}
                </span>
              </div>
              {row.attributesText === null ? null : (
                <code className="break-all whitespace-pre-wrap pl-1 font-mono text-[11px] text-muted-foreground">
                  {row.attributesText}
                </code>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
