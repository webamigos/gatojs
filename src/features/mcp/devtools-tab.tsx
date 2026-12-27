"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { DevtoolsTabProps } from "@/features/devtools/contracts/devtools-tabs";
import {
  toolCallEntrySchema,
  type ToolCallEntry,
} from "./contracts/tool-call-entry.schemas";

const OUTCOME_VARIANT = {
  ok: "success",
  error: "destructive",
  "unknown-tool": "warning",
  refused: "warning",
} as const satisfies Record<ToolCallEntry["outcome"], string>;

function toolCallRows(entries: DevtoolsTabProps["entries"]) {
  return entries
    .flatMap(({ seq, data }) => {
      const call = toolCallEntrySchema.safeParse(data);
      return call.success ? [{ seq, ...call.data }] : [];
    })
    .sort((a, b) => b.seq - a.seq);
}

export default function DevtoolsMcpTab({ entries }: DevtoolsTabProps) {
  const t = useTranslations("mcp");
  const rows = useMemo(() => toolCallRows(entries), [entries]);

  if (rows.length === 0) {
    return (
      <p className="p-2 text-xs text-muted-foreground">{t("devtools-empty")}</p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("devtools-tool")}</TableHead>
          <TableHead>{t("devtools-outcome")}</TableHead>
          <TableHead>{t("devtools-duration")}</TableHead>
          <TableHead>{t("devtools-client")}</TableHead>
          <TableHead>{t("devtools-scope")}</TableHead>
          <TableHead>{t("devtools-organization")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.seq}>
            <TableCell className="font-mono text-xs">{row.tool}</TableCell>
            <TableCell>
              <Badge variant={OUTCOME_VARIANT[row.outcome]}>
                {t(`devtools-outcomes.${row.outcome}`)}
              </Badge>
            </TableCell>
            <TableCell className="text-xs tabular-nums">
              {row.durationMs === null ? "–" : `${row.durationMs} ms`}
            </TableCell>
            <TableCell className="font-mono text-xs">{row.client}</TableCell>
            <TableCell className="text-xs">{row.scope}</TableCell>
            <TableCell className="font-mono text-xs">
              {row.organizationId}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
