import { ArrowRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { formatDateTime } from "@/shared/lib/timezone";
import type {
  StatusHistoryActor,
  StatusHistoryRow,
} from "../contracts/status-view.types";
import type { Workflow } from "../define-workflow";
import { getStatusHistoryQuery } from "../services/queries/status-history-query";
import { getStatusViews, statusView } from "../services/status-views";
import { workflowLabels } from "../services/workflow-labels";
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
  const label = await workflowLabels(workflow);

  function actorName(actor: StatusHistoryActor): string | null {
    switch (actor.kind) {
      case "user":
        return actor.name;
      case "deleted":
        return t("actor-deleted");
      case "system":
        return t("actor-system");
      case "external":
        return t("actor-external");
      case "support":
        return null;
    }
  }

  function transitionLabel(name: string): string {
    return Object.hasOwn(workflow.transitions, name)
      ? label(workflow.transitions[name].labelKey)
      : name;
  }

  function rowChange({ transition, fromStatus, toStatus }: StatusHistoryRow) {
    if (fromStatus === toStatus) {
      return (
        <span className="wrap-anywhere">
          {t("history-approval", {
            transition: transitionLabel(transition as string),
          })}
        </span>
      );
    }
    return (
      <>
        {fromStatus === null ? (
          <span>{t("history-created")}</span>
        ) : (
          <>
            <StatusBadge view={statusView(views, fromStatus)} />
            <ArrowRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="sr-only">{t("history-changed-to")}</span>
          </>
        )}{" "}
        <StatusBadge view={statusView(views, toStatus)} />
      </>
    );
  }

  return (
    <div className="space-y-2 text-sm">
      <ul className={`divide-y ${WRAPPING_BADGES}`}>
        {rows.map((row) => {
          const name =
            row.imported === undefined
              ? actorName(row.actor)
              : (row.imported.author ?? t("history-author-unknown"));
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
                {rowChange(row)}
              </span>
              {name !== null && <span className="wrap-anywhere">{name}</span>}
              {row.imported !== undefined && (
                <Badge variant="outline">{t("history-imported")}</Badge>
              )}
              {row.support && (
                <Badge variant="secondary">{t("support-badge")}</Badge>
              )}
              {row.reason !== null && (
                <p className="w-full whitespace-pre-line wrap-anywhere text-muted-foreground">
                  {row.reason}
                </p>
              )}
              {row.values !== undefined && (
                <dl className="w-full space-y-0.5 text-muted-foreground">
                  {row.values.map(({ label: name, text }, index) => (
                    <div key={index} className="wrap-anywhere">
                      <dt className="inline">{name}:</dt>{" "}
                      <dd className="inline whitespace-pre-line">{text}</dd>
                    </div>
                  ))}
                </dl>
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
