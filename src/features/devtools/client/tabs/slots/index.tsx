"use client";

import { usePathname } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { filterEntries } from "../../../contracts/entry-store";
import { slotRows, type SlotRow } from "../../../contracts/views/slots";
import { outlineSlot } from "../../outline";
import { useStoreSnapshot } from "../../use-entries";
import { useTranslate } from "../../use-translate";

export function SlotsTab(): ReactNode {
  const t = useTranslate("slots");
  const pathname = usePathname();
  const { entries } = useStoreSnapshot();
  const [thisPageOnly, setThisPageOnly] = useState(true);
  const clearOutline = useRef<(() => void) | null>(null);

  const [watchUnmount] = useState(
    () => (node: HTMLElement | null) =>
      node === null ? undefined : () => clearOutline.current?.(),
  );

  const rows = useMemo(
    () =>
      slotRows(
        filterEntries(entries, {
          text: "",
          page: thisPageOnly ? pathname : null,
        }),
        t,
      ),
    [entries, thisPageOnly, pathname, t],
  );

  const startOutline = (row: SlotRow) => {
    clearOutline.current?.();
    clearOutline.current = row.slotId === null ? null : outlineSlot(row.slotId);
  };
  const stopOutline = () => {
    clearOutline.current?.();
    clearOutline.current = null;
  };

  return (
    <div ref={watchUnmount} className="mx-auto w-full max-w-3xl space-y-3">
      <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
        <span aria-hidden>{t("thisPageOnly")}</span>
        <Switch
          checked={thisPageOnly}
          onCheckedChange={setThisPageOnly}
          aria-label={t("thisPageOnly")}
        />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.key}
              onMouseEnter={() => startOutline(row)}
              onMouseLeave={stopOutline}
              className="space-y-1 rounded-lg border border-border bg-card p-3 text-card-foreground"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-medium">
                  {row.title}
                </span>
                <Badge variant="secondary">
                  {t(row.kind === "slot" ? "slotKind" : "overrideKind")}
                </Badge>
                {row.status !== null && (
                  <span className="text-xs text-muted-foreground">
                    {row.status}
                  </span>
                )}
              </div>
              {row.contributions.length > 0 && (
                <ul className="space-y-0.5 text-xs">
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
