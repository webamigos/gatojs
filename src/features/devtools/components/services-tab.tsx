"use client";

import { useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { DevtoolsTabProps } from "../contracts/devtools-tabs";
import { buildServiceRows, type ServiceRow } from "../contracts/views/services";

function joinPresent(parts: readonly (string | null)[]): string {
  return parts.filter((part) => part !== null).join(" · ");
}

function labelled(label: string, id: string | null): string | null {
  return id === null ? null : `${label}: ${id}`;
}

function ServiceRowView({ row }: { row: ServiceRow }): ReactNode {
  const t = useTranslations("devtools");
  const caller =
    row.organizationId === null
      ? t("services.system-call")
      : joinPresent([
          labelled(t("services.organization"), row.organizationId),
          labelled(t("services.user"), row.actorUserId),
        ]);
  return (
    <li className="space-y-1.5 rounded-lg border border-border bg-card p-2 text-card-foreground">
      <p className="text-sm font-medium break-words">
        {row.service} · {row.method} {row.path}
        {row.status === null ? "" : ` · ${row.status}`}
      </p>
      {row.code === null ? null : (
        <p role="alert" className="text-xs break-words text-destructive">
          {joinPresent([row.code, row.problem])}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t("services.attempts")}: {row.attempts} · {row.durationMs} ms
      </p>
      <p className="text-xs break-words text-muted-foreground">
        {joinPresent([caller, labelled(t("services.request"), row.requestId)])}
      </p>
    </li>
  );
}

export default function ServicesTab({ entries }: DevtoolsTabProps): ReactNode {
  const t = useTranslations("devtools");
  const rows = useMemo(() => buildServiceRows(entries), [entries]);

  if (rows.length === 0) {
    return (
      <p className="p-2 text-xs text-muted-foreground">{t("services.empty")}</p>
    );
  }
  return (
    <ul className="space-y-2 p-2">
      {rows.map((row) => (
        <ServiceRowView key={row.seq} row={row} />
      ))}
    </ul>
  );
}
