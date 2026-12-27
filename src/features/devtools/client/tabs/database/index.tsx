"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/shared/lib/utils";
import type {
  DevtoolsEntry,
  QueryEntryData,
  TenantScopeEntryData,
} from "@/shared/lib/devtools/kinds";
import { formatSql, shortenSql } from "../../../contracts/sql-format";
import { databaseRows, refusalCount } from "../../../contracts/views/database";
import { dataOf, formatDuration } from "../../../contracts/views/entry-data";
import { useEntries } from "../../use-entries";
import { JsonTree } from "../json-tree";
import { selectedRowRef } from "../scroll-selected-row";
import { TabEmpty } from "../tab-empty";
import { WindowedRows } from "../windowed-rows";
import { SqlText } from "./sql-text";

const COPIED_FOR_MS = 2000;

type CopyStatus = "idle" | "copied" | "failed";

const BADGE_VARIANT = {
  "possible-n-plus-one": "warning",
  slow: "warning",
  refused: "destructive",
  bypass: "info",
  warned: "warning",
} as const;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="font-mono text-xs text-foreground">{children}</div>
    </div>
  );
}

function useCopyStatus() {
  const [status, setStatus] = useState<CopyStatus>("idle");
  useEffect(() => {
    if (status !== "copied") {
      return undefined;
    }
    const timer = setTimeout(() => setStatus("idle"), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [status]);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  };
  return { status, copy };
}

function SqlBlock({ sql }: { sql: string }) {
  const t = useTranslations("database.details");
  const tEntries = useTranslations("entries");
  const [raw, setRaw] = useState(false);
  const { status, copy } = useCopyStatus();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-end gap-2">
        {status === "failed" ? (
          <span role="status" className="text-xs text-muted-foreground">
            {tEntries("copyFailed")}
          </span>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          aria-pressed={raw}
          onClick={() => setRaw(!raw)}
        >
          {raw ? t("formatted") : t("raw")}
        </Button>
        <Button variant="outline" size="sm" onClick={() => void copy(sql)}>
          {status === "copied" ? t("copied") : t("copy")}
        </Button>
      </div>
      <pre className="whitespace-pre-wrap wrap-anywhere font-mono text-xs text-foreground">
        {raw ? sql : <SqlText sql={formatSql(shortenSql(sql))} />}
      </pre>
    </div>
  );
}

function QueryDetails({ entry }: { entry: DevtoolsEntry }) {
  const t = useTranslations("database.details");
  const data = dataOf<QueryEntryData>(entry);
  return (
    <div className="flex flex-col gap-3">
      <SqlBlock sql={data.sql} />
      <Field label={t("duration")}>{formatDuration(data.durationMs)}</Field>
      {data.target === null || data.target === undefined ? null : (
        <Field label={t("target")}>{data.target}</Field>
      )}
      {data.params === undefined ? null : (
        <Field label={t("params")}>
          <JsonTree value={data.params} />
        </Field>
      )}
    </div>
  );
}

function TenantScopeDetails({ entry }: { entry: DevtoolsEntry }) {
  const t = useTranslations("database.details");
  const tBadge = useTranslations("database.badge");
  const data = dataOf<TenantScopeEntryData>(entry);
  return (
    <div className="flex flex-col gap-3">
      <Field label={t("model")}>{data.model}</Field>
      <Field label={t("operation")}>{data.operation}</Field>
      <Field label={t("outcome")}>{tBadge(data.outcome)}</Field>
      {data.reason === null ? null : (
        <Field label={t("reason")}>{data.reason}</Field>
      )}
    </div>
  );
}

export function DatabaseTab() {
  const t = useTranslations("database");
  const tEntries = useTranslations("entries");
  const entries = useEntries();
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const rows = useMemo(() => databaseRows(entries), [entries]);
  const refused = refusalCount(entries);

  if (rows.length === 0) {
    return <TabEmpty>{t("empty")}</TabEmpty>;
  }

  const selected = entries.find((entry) => entry.seq === selectedSeq);
  const renderSelected = () => {
    if (selected === undefined) {
      return (
        <p className="text-xs text-muted-foreground">{tEntries("select")}</p>
      );
    }
    return selected.kind === "tenant-scope" ? (
      <TenantScopeDetails entry={selected} />
    ) : (
      <QueryDetails entry={selected} />
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {refused > 0 ? (
        <div>
          <Badge variant="destructive">
            {t("refusedCount", { count: refused })}
          </Badge>
        </div>
      ) : null}
      <div className="grid h-full min-h-0 flex-1 gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex min-h-0 min-w-0 flex-col">
          <WindowedRows
            rows={rows}
            chosenSeq={selectedSeq}
            onMove={setSelectedSeq}
            className="flex min-h-0 min-w-0 flex-col divide-y divide-border overflow-auto"
          >
            {(row) => (
              <li key={row.seq} data-tone={row.tone} className="min-w-0">
                <button
                  ref={selectedRowRef(row.seq === selectedSeq)}
                  type="button"
                  aria-pressed={row.seq === selectedSeq}
                  onClick={() => setSelectedSeq(row.seq)}
                  className={cn(
                    "flex w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                    row.seq === selectedSeq && "bg-muted",
                  )}
                >
                  <span
                    className={
                      row.tone === "error"
                        ? "min-w-0 flex-1 wrap-anywhere font-mono text-xs text-destructive"
                        : "min-w-0 flex-1 wrap-anywhere font-mono text-xs text-foreground"
                    }
                  >
                    {row.sql === null ? (
                      row.title
                    ) : (
                      <SqlText sql={shortenSql(row.sql)} />
                    )}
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
                </button>
              </li>
            )}
          </WindowedRows>
        </div>
        <div
          key={selectedSeq ?? "none"}
          role="group"
          aria-label={tEntries("details")}
          className="min-h-0 min-w-0 overflow-auto rounded-md border border-border bg-card p-3"
        >
          {renderSelected()}
        </div>
      </div>
    </div>
  );
}
