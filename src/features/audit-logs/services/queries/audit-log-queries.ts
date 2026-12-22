import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import type { PaginatedResult } from "@/shared/types/common";
import {
  AUDIT_LOG_ACTOR_SELECT,
  loadImpersonators,
  toAuditLogRow,
} from "../audit-log-mapper";
import { createdAtRange } from "../created-at-range";
import { auditLogFiltersSchema } from "../../contracts/audit-log.schemas";
import type {
  AuditLogActorOption,
  AuditLogFilters,
  AuditLogRow,
} from "../../contracts/audit-log.types";

const MODULE_KEY = "audit-logs";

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
    createdAt: createdAtRange(filters, timeZone),
  };
}

export async function listAuditLogsQuery(
  input: unknown,
): Promise<PaginatedResult<AuditLogRow>> {
  const { organizationId, userId, timezone } =
    await requireModuleAccess(MODULE_KEY);
  const filters = auditLogFiltersSchema.parse(input);
  const where = buildWhere(organizationId, filters, timezone);

  const [rows, totalItems] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: [{ [filters.sortBy]: filters.sortDir }, { id: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      include: { user: { select: AUDIT_LOG_ACTOR_SELECT } },
    }),
    prisma.auditLog.count({ where }),
  ]);

  const impersonators = await loadImpersonators(rows);

  return {
    items: rows.map((row) => toAuditLogRow(row, impersonators, userId)),
    totalItems,
    totalPages: Math.ceil(totalItems / filters.pageSize),
    currentPage: filters.page,
    pageSize: filters.pageSize,
  };
}

export async function listAuditLogActorsQuery(): Promise<
  AuditLogActorOption[]
> {
  const { organizationId } = await requireModuleAccess(MODULE_KEY);

  const users = await prisma.user.findMany({
    where: { auditLogs: { some: { organizationId } } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return users;
}
