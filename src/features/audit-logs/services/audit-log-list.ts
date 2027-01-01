import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { defineListSource } from "@/shared/lib/list/list-export";
import { prisma } from "@/shared/lib/prisma";
import { momentsOfDays } from "@/shared/lib/timezone";
import { auditLogFiltersSchema } from "../contracts/audit-log.schemas";
import type {
  AuditLogFilters,
  AuditLogRow,
} from "../contracts/audit-log.types";
import {
  AUDIT_LOG_ACTOR_SELECT,
  loadImpersonators,
  toAuditLogRow,
} from "./audit-log-mapper";

function buildWhere(
  organizationId: string,
  filters: AuditLogFilters,
  timeZone: string,
): Prisma.AuditLogWhereInput {
  return {
    organizationId,
    userId: filters.userId,
    action: filters.action,
    entityType: filters.entityType,
    entityId: filters.entityId,
    createdAt: momentsOfDays(filters, timeZone),
  };
}

export interface AuditLogListRow extends AuditLogRow {
  impersonatorId: string | null;
}

export const auditLogList = defineListSource<AuditLogListRow>({
  module: "audit-logs",
  groups: ({ organizationId, userId, timezone }, input) => {
    const filters = auditLogFiltersSchema.parse(input);
    const where = buildWhere(organizationId, filters, timezone);
    return [
      {
        count: () => prisma.auditLog.count({ where }),
        find: async (window) => {
          const rows = await prisma.auditLog.findMany({
            ...window,
            where,
            orderBy: [{ [filters.sortBy]: filters.sortDir }, { id: "asc" }],
            include: { user: { select: AUDIT_LOG_ACTOR_SELECT } },
          });
          const impersonators = await loadImpersonators(rows);
          return rows.map((row) => ({
            ...toAuditLogRow(row, impersonators, userId),
            impersonatorId: row.impersonatedBy,
          }));
        },
      },
    ];
  },
});
