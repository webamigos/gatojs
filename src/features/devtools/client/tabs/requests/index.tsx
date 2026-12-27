"use client";

import { useId, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  kindTone,
  methodTone,
  requestChildRow,
  requestChildren,
  requestRows,
  statusTone,
  type RequestDetail,
  type RequestRow,
} from "../../../contracts/views/requests";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { useEntries } from "../../use-entries";
import { TabEmpty } from "../tab-empty";
import { WindowedRows } from "../windowed-rows";

function RequestDetails({
  id,
  entries,
  requestId,
}: {
  id: string;
  entries: DevtoolsEntry[];
  requestId: string | null;
}) {
  const t = useTranslations("requests");
  const children = useMemo(
    () => (requestId === null ? [] : requestChildren(entries, requestId)),
    [entries, requestId],
  );

  if (children.length === 0) {
    return (
      <p id={id} className="py-2 pl-4 text-xs text-muted-foreground">
        {t("noRelated")}
      </p>
    );
  }

  return (
    <ul id={id} className="flex flex-col gap-1 py-2 pl-4">
      {children.map((child) => {
        const row = requestChildRow(child);
        return (
          <li key={row.seq} className="flex items-center gap-2 text-xs">
            <Badge variant={kindTone(row.kind)} data-tone={kindTone(row.kind)}>
              {t.has(`kinds.${row.kind}`) ? t(`kinds.${row.kind}`) : row.kind}
            </Badge>
            <span className="min-w-0 wrap-anywhere font-mono text-foreground">
              {row.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function RequestTitle({ row }: { row: RequestRow }) {
  if (row.truncated) {
    return (
      <span className="min-w-0 flex-1 wrap-anywhere font-mono text-xs text-foreground">
        {row.title}
      </span>
    );
  }
  const tone = methodTone(row.method);
  const name = row.toolName ?? row.commandKey;
  return (
    <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-2">
      <Badge variant={tone} data-tone={tone} className="font-mono">
        {row.method}
      </Badge>{" "}
      <span className="min-w-0 wrap-anywhere font-mono text-xs text-foreground">
        {row.path}
      </span>
      {name === null ? null : (
        <span className="min-w-0 wrap-anywhere font-mono text-xs text-muted-foreground">
          {` · ${name}`}
        </span>
      )}
    </span>
  );
}

function RequestItem({
  row,
  open,
  onToggle,
  entries,
}: {
  row: RequestRow;
  open: boolean;
  onToggle: () => void;
  entries: DevtoolsEntry[];
}) {
  const t = useTranslations("requests");
  const tBadges = useTranslations("badges");
  const detailText = (detail: RequestDetail) =>
    detail.kind === "action"
      ? t("detail.action", { id: detail.id })
      : detail.route;
  const detailsId = useId();
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md py-1.5 text-left hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <RequestTitle row={row} />
        {row.detail === null ? null : (
          <span className="min-w-0 wrap-anywhere text-xs text-muted-foreground">
            {detailText(row.detail)}
          </span>
        )}
        {row.truncated ? (
          <Badge variant="warning">{tBadges("truncated")}</Badge>
        ) : null}
        {row.status === null ? null : (
          <Badge
            variant={statusTone(row.status)}
            data-tone={statusTone(row.status)}
            aria-label={t("statusLabel", { status: row.status })}
          >
            {row.status}
          </Badge>
        )}
        {row.duration === null ? null : (
          <span className="text-xs tabular-nums text-muted-foreground">
            {row.duration}
          </span>
        )}
      </button>
      {open ? (
        <RequestDetails
          id={detailsId}
          entries={entries}
          requestId={row.requestId}
        />
      ) : null}
    </li>
  );
}

export function RequestsTab() {
  const t = useTranslations("requests");
  const entries = useEntries();
  const rows = useMemo(() => requestRows(entries), [entries]);
  const [openSeq, setOpenSeq] = useState<number | null>(null);

  if (rows.length === 0) {
    return <TabEmpty>{t("empty")}</TabEmpty>;
  }

  return (
    <WindowedRows
      rows={rows}
      chosenSeq={openSeq}
      className="flex flex-col divide-y divide-border"
    >
      {(row) => (
        <RequestItem
          key={row.seq}
          row={row}
          open={openSeq === row.seq}
          onToggle={() => setOpenSeq(openSeq === row.seq ? null : row.seq)}
          entries={entries}
        />
      )}
    </WindowedRows>
  );
}
