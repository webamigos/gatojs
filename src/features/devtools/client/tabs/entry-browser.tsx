import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/shared/lib/utils";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { filterEntries } from "../../contracts/entry-store";
import type { RowBadge } from "../../contracts/views/message";
import { useEntries } from "../use-entries";
import { EmptyState } from "./empty-state";
import { JsonTree } from "./json-tree";
import { ViewBadge } from "./view-badge";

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
  onSelect,
}: {
  description: EntryRowDescription;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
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

export function EntryBrowser({
  kind,
  emptyTitle,
  emptyHint,
  describeRow,
  renderDetails,
}: EntryBrowserProps) {
  const t = useTranslations("entries");
  const entries = useEntries(kind);
  const [text, setText] = useState("");
  const [selectedSeq, setSelectedSeq] = useState<number | null>(null);

  if (entries.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />;
  }

  const visible = filterEntries(entries, { text, page: null }).reverse();
  const selected = entries.find((entry) => entry.seq === selectedSeq);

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
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto">
          {visible.length === 0 ? (
            <p className="p-2 text-xs text-muted-foreground">{t("noMatch")}</p>
          ) : (
            visible.map((entry) => (
              <EntryRow
                key={entry.seq}
                description={describeRow(entry)}
                selected={entry.seq === selectedSeq}
                onSelect={() => setSelectedSeq(entry.seq)}
              />
            ))
          )}
        </div>
      </div>
      <div
        role="group"
        aria-label={t("details")}
        className="min-h-0 overflow-auto rounded-md border border-border bg-card p-3"
      >
        {selected === undefined ? (
          <p className="text-xs text-muted-foreground">{t("select")}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void navigator.clipboard.writeText(
                    JSON.stringify(selected.data, null, 2),
                  )
                }
              >
                {t("copy")}
              </Button>
            </div>
            {renderDetails(selected)}
            <JsonTree value={selected.data} />
          </div>
        )}
      </div>
    </div>
  );
}
