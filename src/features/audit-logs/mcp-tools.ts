import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import {
  auditEntryListInputSchema,
  auditEntryListSchema,
} from "./contracts/audit-entry-list.schemas";
import { listAuditEntriesQuery } from "./services/queries/list-audit-entries-query";

export const mcpTools = defineMcpTools("audit-logs", {
  "audit-logs.list": defineQueryTool({
    title: "List audit log entries",
    description:
      "Lists who did what and when in the organization, newest first, without the changed data. Filters by action and by days in the timezone of the organization. When hasMore is true, add the number of returned items to offset to read on.",
    input: auditEntryListInputSchema,
    output: auditEntryListSchema,
    run: listAuditEntriesQuery,
  }),
});
