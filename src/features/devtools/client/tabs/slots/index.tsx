"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { slotRows, type SlotRow } from "../../../contracts/views/slots";
import { outlineSlot } from "../../outline";
import { useEntries } from "../../use-entries";
import { useTranslate } from "../../use-translate";

const NO_OUTLINE = () => undefined;

export function SlotsTab(): ReactNode {
  const t = useTranslate("slots");
  const tBadges = useTranslations("badges");
  const entries = useEntries();
  const clearOutline = useRef<() => void>(NO_OUTLINE);

  const [watchUnmount] = useState(() => () => () => clearOutline.current());

  const rows = useMemo(() => slotRows(entries, t), [entries, t]);

  const startOutline = (row: SlotRow) => {
    clearOutline.current();
    clearOutline.current =
      row.slotId === null ? NO_OUTLINE : outlineSlot(row.slotId);
  };
  const stopOutline = () => {
    clearOutline.current();
    clearOutline.current = NO_OUTLINE;
  };

  return (
    <div ref={watchUnmount} className="mx-auto w-full max-w-3xl space-y-3">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.key}
              className="rounded-lg border border-border bg-card text-card-foreground"
            >
              <button
                type="button"
                onMouseEnter={() => startOutline(row)}
                onMouseLeave={stopOutline}
                onFocus={() => startOutline(row)}
                onBlur={stopOutline}
                className="flex w-full flex-wrap items-center gap-2 rounded-lg p-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="font-mono text-sm font-medium">
                  {row.title}
                </span>
                <Badge variant="secondary">
                  {t(row.kind === "slot" ? "slotKind" : "overrideKind")}
                </Badge>
                {row.truncated && (
                  <Badge variant="warning">{tBadges("truncated")}</Badge>
                )}
                {row.status !== null && (
                  <span className="text-xs text-muted-foreground">
                    {row.status}
                  </span>
                )}
              </button>
              {row.contributions.length > 0 && (
                <ul className="space-y-0.5 px-3 pb-3 text-xs">
                  {row.contributions.map((contribution) => (
                    <li key={contribution.id} className="flex gap-2">
                      <span className="font-mono">{contribution.id}</span>
                      <span className="text-muted-foreground">
                        {contribution.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
