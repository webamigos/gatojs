import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import { accountAuditLogFiltersSchema } from "../../contracts/account-audit-log.schemas";
import type {
  AccountAuditLogFilters,
  AccountAuditLogImpersonator,
  AccountAuditLogRow,
} from "../../contracts/account-audit-log.types";
import { loadImpersonators, type ImpersonatorsById } from "../audit-log-mapper";
import { createdAtRange } from "../created-at-range";

const PERSON_SELECT = { id: true, name: true } as const;

function buildWhere(
  filters: AccountAuditLogFilters,
  timeZone: string,
): Prisma.AccountAuditLogWhereInput {
  return {
    action: filters.action,
    subjectUserId: filters.subjectUserId,
    createdAt: createdAtRange(filters, timeZone),
  };
}

function impersonatorOf(
  id: string | null,
  impersonators: ImpersonatorsById,
): AccountAuditLogImpersonator | null {
  return id === null ? null : (impersonators.get(id) ?? { id, name: null });
}

export async function listAccountAuditLogsQuery(
  input: unknown,
  timeZone: string,
): Promise<PaginatedResult<AccountAuditLogRow> | null> {
  const admin = await getAdminUserOrNull();
  if (admin === null) {
    return null;
  }
  const filters = accountAuditLogFiltersSchema.parse(input);
  const where = buildWhere(filters, timeZone);

  const [records, totalItems] = await Promise.all([
    prisma.accountAuditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      include: {
        subject: { select: PERSON_SELECT },
        actor: { select: PERSON_SELECT },
      },
    }),
    prisma.accountAuditLog.count({ where }),
  ]);

  const impersonators = await loadImpersonators(records);

  return {
    items: records.map((record) => ({
      id: record.id,
      createdAt: record.createdAt,
      action: record.action,
      subject: record.subject,
      actor: record.actor,
      impersonator: impersonatorOf(record.impersonatedBy, impersonators),
      oldData: record.oldData,
      newData: record.newData,
      channel: record.channel,
    })),
    totalItems,
    totalPages: Math.ceil(totalItems / filters.pageSize),
    currentPage: filters.page,
    pageSize: filters.pageSize,
  };
}
