"use client";

import { useTransition } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { DataTableColumnVisibility } from "@/components/ui/data-table-column-visibility";
import { useColumnVisibility } from "@/components/ui/use-column-visibility";
import { Link } from "@/i18n/routing";
import type { LoadOlder } from "@/shared/components/log-pages/use-log-pages";
import { PageHeader } from "@/shared/components/page-header";
import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import type {
  ApiKeyCallPage,
  ApiKeyCallRow,
} from "../contracts/call-log.types";
import { buildCallColumns } from "./api-key-call-columns";
import { ApiKeyCalls } from "./api-key-calls";
import { OutcomeFilter } from "./outcome-filter";

interface ApiKeyActivityProps {
  name: string | null;
  calls: ApiKeyCallPage;
  outcome: CallOutcome | null;
  limit: number;
  retentionDays: number;
  loadOlder: LoadOlder<ApiKeyCallRow>;
}

export function ApiKeyActivity({
  name,
  calls,
  outcome,
  limit,
  retentionDays,
  loadOlder,
}: ApiKeyActivityProps) {
  const t = useTranslations("api-keys");
  const [columnVisibility, setColumnVisibility] = useColumnVisibility();
  const [navigating, startNavigation] = useTransition();
  const columns = buildCallColumns(t);

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <Link
          href="/api-keys"
          className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("back-to-keys")}
        </Link>
        <PageHeader
          title={
            <span className="wrap-anywhere">
              {t("activity-title", { name: name ?? t("deleted-key") })}
            </span>
          }
          description={t("activity-description", {
            limit,
            days: retentionDays,
          })}
        />
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <OutcomeFilter outcome={outcome} startNavigation={startNavigation} />
          {calls.items.length > 0 && (
            <DataTableColumnVisibility
              columns={columns}
              visibility={columnVisibility}
              onVisibilityChange={setColumnVisibility}
              size="default"
            />
          )}
        </div>
        <div aria-busy={navigating} className="space-y-3">
          <ApiKeyCalls
            key={outcome ?? "all"}
            calls={calls}
            emptyText={
              outcome === null ? t("activity-empty") : t("activity-no-matches")
            }
            columns={columns}
            columnVisibility={columnVisibility}
            onColumnVisibilityChange={setColumnVisibility}
            loadOlder={loadOlder}
          />
        </div>
      </div>
    </div>
  );
}
