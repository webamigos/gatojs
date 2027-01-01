import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { loadPage } from "@/shared/lib/list/load-page";
import type { PaginatedResult } from "@/shared/types/common";
import { auditLogFiltersSchema } from "../../contracts/audit-log.schemas";
import type { AuditLogRow } from "../../contracts/audit-log.types";
import { auditLogList } from "../audit-log-list";

export async function listAuditLogsQuery(
  input: unknown,
): Promise<PaginatedResult<AuditLogRow>> {
  const context = await requireModuleAccess("audit-logs");
  const { page, pageSize } = auditLogFiltersSchema.parse(input);
  return loadPage({
    page,
    pageSize,
    groups: auditLogList.groups(context, input),
  });
}
