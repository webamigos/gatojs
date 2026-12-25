"use client";

import { useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { useTimezone } from "@/shared/components/timezone/timezone-provider";
import { formatDateTime } from "@/shared/lib/timezone";
import type { AuditLogRow } from "../contracts/audit-log.types";

type ChangeData = Pick<AuditLogRow, "oldData" | "newData" | "correlationId">;

function subscribeToNothing() {
  return () => {};
}

function useIsMounted(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

export function CreatedAtCell({ createdAt }: { createdAt: Date }) {
  const isMounted = useIsMounted();
  const locale = useLocale();
  const timeZone = useTimezone();
  return (
    <time
      dateTime={createdAt.toISOString()}
      className="whitespace-nowrap text-xs text-muted-foreground"
    >
      {isMounted
        ? formatDateTime(createdAt, {
            timeZone,
            locale,
            style: "dateTimeWithSeconds",
          })
        : null}
    </time>
  );
}

export function ChannelBadge({ channel }: { channel: AuditLogRow["channel"] }) {
  const t = useTranslations("audit-logs");
  if (channel === "API") {
    return <Badge variant="info">{t("badge-api")}</Badge>;
  }
  if (channel === "MCP") {
    return <Badge variant="info">{t("badge-mcp")}</Badge>;
  }
  if (channel === "SYSTEM") {
    return <Badge variant="secondary">{t("badge-system")}</Badge>;
  }
  return null;
}

interface ActorCellProps {
  actor: { name: string } | null;
  impersonator: { id: string; name: string | null } | null;
}

export function ActorCell({ actor, impersonator }: ActorCellProps) {
  const t = useTranslations("audit-logs");
  const actorName = actor?.name ?? t("source-system");
  return (
    <div>
      <span className="text-sm">{actorName}</span>
      {impersonator && (
        <div className="text-xs text-muted-foreground">
          {t("impersonated-by", {
            target: actorName,
            actor: impersonator.name ?? impersonator.id,
          })}
        </div>
      )}
    </div>
  );
}

function ChangeDetails({ row }: { row: ChangeData }) {
  const t = useTranslations("audit-logs");
  const sections = [
    { label: t("detail-before"), data: row.oldData },
    { label: t("detail-after"), data: row.newData },
  ];
  return (
    <div className="grid gap-3 px-4 py-3 md:grid-cols-2">
      {sections.map(({ label, data }) => (
        <div key={label}>
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <pre className="overflow-x-auto rounded border bg-background p-2 text-[11px]">
            {data === null ? "-" : JSON.stringify(data, null, 2)}
          </pre>
        </div>
      ))}
      {row.correlationId && (
        <div className="md:col-span-2">
          <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t("detail-correlation-id")}
          </p>
          <p className="font-mono text-[11px] break-all">{row.correlationId}</p>
        </div>
      )}
    </div>
  );
}

export function renderChangeDetails({ original }: { original: ChangeData }) {
  const hasDetails =
    original.oldData !== null ||
    original.newData !== null ||
    Boolean(original.correlationId);
  return hasDetails ? <ChangeDetails row={original} /> : null;
}
