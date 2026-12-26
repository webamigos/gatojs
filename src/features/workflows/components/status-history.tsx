import { ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { formatDateTime } from "@/shared/lib/timezone";
import type { StatusHistoryActor } from "../contracts/status-view.types";
import type { Workflow } from "../define-workflow";
import { getStatusHistoryQuery } from "../services/queries/status-history-query";
import { getStatusViews, statusView } from "../services/status-views";
import { StatusBadge } from "./status-badge";

const WRAPPING_BADGES =
  "**:data-[slot=badge]:h-auto **:data-[slot=badge]:max-w-full **:data-[slot=badge]:whitespace-normal **:data-[slot=badge]:wrap-anywhere";

interface StatusHistoryProps {
  workflow: Workflow;
  recordId: string;
}

export async function StatusHistory({
  workflow,
  recordId,
}: StatusHistoryProps) {
  const { rows, limited } = await getStatusHistoryQuery(workflow, recordId);
  const t = await getTranslations("workflows");

  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{t("history-empty")}</p>
    );
  }

  const { timezone: timeZone } = await getOrgContext();
  const locale = await getLocale();
  const views = await getStatusViews(workflow);

  function actorName(actor: StatusHistoryActor): string | null {
    switch (actor.kind) {
      case "user":
        return actor.name;
      case "deleted":
        return t("actor-deleted");
      case "system":
        return t("actor-system");
      case "support":
        return null;
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <ul className={`divide-y ${WRAPPING_BADGES}`}>
        {rows.map((row) => {
          const name = actorName(row.actor);
          return (
            <li
              key={row.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
            >
              <time
                dateTime={row.createdAt.toISOString()}
                className="text-muted-foreground"
              >
                {formatDateTime(row.createdAt, { timeZone, locale })}
              </time>
              <span className="flex max-w-full flex-wrap items-center gap-1.5">
                {row.fromStatus === null ? (
                  <span>{t("history-created")}</span>
                ) : (
                  <>
                    <StatusBadge view={statusView(views, row.fromStatus)} />
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-muted-foreground"
                    />
                    <span className="sr-only">{t("history-changed-to")}</span>
                  </>
                )}{" "}
                <StatusBadge view={statusView(views, row.toStatus)} />
              </span>
              {name !== null && <span className="wrap-anywhere">{name}</span>}
              {row.support && (
                <Badge variant="secondary">{t("support-badge")}</Badge>
              )}
              {row.reason !== null && (
                <p className="w-full whitespace-pre-line wrap-anywhere text-muted-foreground">
                  {row.reason}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {limited && (
        <p className="text-muted-foreground">{t("history-limited")}</p>
      )}
    </div>
  );
}
