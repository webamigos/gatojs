import { modules } from "@/modules.data.generated";
import type { AuditChannel } from "@/shared/lib/audit";
import {
  defineListExport,
  type ExportTexts,
} from "@/shared/lib/list/list-export";
import { findAuditActionLabel } from "./components/audit-action-labels";
import { auditLogList } from "./services/audit-log-list";

const CHANNEL_KEYS: Partial<Record<AuditChannel, string>> = {
  API: "audit-logs.badge-api",
  MCP: "audit-logs.badge-mcp",
  SYSTEM: "audit-logs.badge-system",
};

function actionText(action: string, { text }: ExportTexts): string {
  const label = findAuditActionLabel(action, modules);
  return label === null ? action : text(`${label.namespace}.${label.labelKey}`);
}

function channelText(
  channel: AuditChannel,
  { text }: ExportTexts,
): string | null {
  const key = CHANNEL_KEYS[channel];
  return key === undefined ? null : text(key);
}

export const listExports = [
  defineListExport({
    key: "audit-logs.entries",
    source: auditLogList,
    permission: "audit-logs.export",
    columns: [
      { key: "created-at", type: "moment", value: (row) => row.createdAt },
      {
        key: "action",
        type: "text",
        value: (row, texts) => actionText(row.action, texts),
      },
      { key: "entity-type", type: "text", value: (row) => row.entityType },
      { key: "entity-id", type: "text", value: (row) => row.entityId },
      {
        key: "actor",
        type: "text",
        value: (row, { text }) =>
          row.actor?.name ?? text("audit-logs.source-system"),
      },
      {
        key: "actor-email",
        type: "text",
        value: (row) => row.actor?.email ?? null,
      },
      {
        key: "impersonator",
        type: "text",
        value: (row) => row.impersonatedBy?.name ?? row.impersonatorId,
      },
      {
        key: "channel",
        type: "text",
        value: (row, texts) => channelText(row.channel, texts),
      },
      { key: "service-mode", type: "yes-no", value: (row) => row.serviceMode },
    ],
  }),
];
