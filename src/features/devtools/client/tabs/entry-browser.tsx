import { useId, useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/shared/lib/utils";
import {
  isTruncatedData,
  type DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import { filterEntries } from "../../contracts/entry-store";
import { isDataRecord, type RowBadge } from "../../contracts/views/message";
import { useEntries } from "../use-entries";
import { EmptyState } from "./empty-state";
import { JsonTree } from "./json-tree";
import { selectedRowRef } from "./scroll-selected-row";
import { ViewBadge } from "./view-badge";
import { WindowedRows } from "./windowed-rows";

export type EntryRowDescription = {
  title: string;
  badge: RowBadge;
  subtitle: string;
  trailing: string | null;
};

export type EntryBrowserProps = {
  kind: string;
  emptyTitle: string;
  emptyHint: string;
  describeRow: (entry: DevtoolsEntry) => EntryRowDescription;
  renderDetails: (entry: DevtoolsEntry) => ReactNode;
};

function EntryRow({
  description,
  selected,
  detailsId,
  onSelect,
}: {
  description: EntryRowDescription;
  selected: boolean;
  detailsId: string;
  onSelect: () => void;
}) {
  return (
    <button
      ref={selectedRowRef(selected)}
      type="button"
      aria-pressed={selected}
      aria-controls={selected ? detailsId : undefined}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer flex-col gap-0.5 rounded-md border border-transparent px-2.5 py-1.5 text-left outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        selected && "border-border bg-muted",
      )}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs font-medium text-foreground">
          {description.title}
        </span>
        <ViewBadge badge={description.badge} />
      </span>
      <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="truncate">{description.subtitle}</span>
        {description.trailing === null ? null : (
          <span className="shrink-0 tabular-nums">{description.trailing}</span>
        )}
      </span>
    </button>
  );
}

type CopyStatus = "copied" | "failed";

const COPY_STATUS_MESSAGE: Record<CopyStatus, string> = {
  copied: "copied",
  failed: "copyFailed",
};

function EntryDetails({
  entry,
  children,
}: {
  entry: DevtoolsEntry;
  children: ReactNode;
}) {
  const t = useTranslations("entries");
  const [copyStatus, setCopyStatus] = useState<CopyStatus | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entry.data, null, 2));
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-end gap-2">
        {copyStatus === null ? null : (
          <span role="status" className="text-xs text-muted-foreground">
            {t(COPY_STATUS_MESSAGE[copyStatus])}
          </span>
        )}
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          {t("copy")}
        </Button>
      </div>
      {children}
      <JsonTree value={entry.data} />
    </div>
  );
}

function describeTruncated(preview: string): EntryRowDescription {
  return { title: preview, badge: "truncated", subtitle: "", trailing: null };
}

export function EntryBrowser({
  kind,
  emptyTitle,
  emptyHint,
  describeRow,
  renderDetails,
}: EntryBrowserProps) {
  const t = useTranslations("entries");
  const received = useEntries(kind);
  const entries = useMemo(
    () => received.filter((entry) => isDataRecord(entry.data)),
    [received],
  );
  const detailsId = useId();
  const [text, setText] = useState("");
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);
  const visible = useMemo(
    () => filterEntries(entries, { text, page: null }).reverse(),
    [entries, text],
  );

  if (entries.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />;
  }

  const selected = visible.find((entry) => entry.seq === selectedSeq);

  return (
    <div className="grid h-full min-h-0 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex min-h-0 flex-col gap-2">
        <Input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={t("filter")}
          placeholder={t("filter")}
          className="h-8 text-xs md:text-xs"
        />
        {visible.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">{t("noMatch")}</p>
        ) : (
          <WindowedRows
            rows={visible}
            chosenSeq={selectedSeq}
            onMove={setSelectedSeq}
            className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto"
          >
            {(entry) => (
              <li key={entry.seq}>
                <EntryRow
                  description={
                    isTruncatedData(entry.data)
                      ? describeTruncated(entry.data.preview)
                      : describeRow(entry)
                  }
                  selected={entry.seq === selectedSeq}
                  detailsId={detailsId}
                  onSelect={() => setSelectedSeq(entry.seq)}
                />
              </li>
            )}
          </WindowedRows>
        )}
      </div>
      <div
        key={selectedSeq ?? "none"}
        id={detailsId}
        role="group"
        aria-label={t("details")}
        className="min-h-0 overflow-auto rounded-md border border-border bg-card p-3"
      >
        {selected === undefined ? (
          <p className="text-xs text-muted-foreground">{t("select")}</p>
        ) : (
          <EntryDetails entry={selected}>
            {isTruncatedData(selected.data) ? null : renderDetails(selected)}
          </EntryDetails>
        )}
      </div>
    </div>
  );
}
