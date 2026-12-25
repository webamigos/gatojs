import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type {
  AuditEntryList,
  AuditEntryListInput,
} from "../../contracts/audit-entry-list.schemas";
import type { AuditLogImpersonator } from "../../contracts/audit-log.types";
import { loadImpersonators } from "../audit-log-mapper";
import { createdAtRange } from "../created-at-range";

function actorText(
  user: { name: string } | null,
  impersonator: AuditLogImpersonator | undefined,
): string {
  const name = user?.name ?? "System";
  return impersonator === undefined
    ? name
    : `as ${name}, by ${impersonator.name}`;
}

export async function listAuditEntriesQuery({
  action,
  from,
  to,
  ...window
}: AuditEntryListInput): Promise<AuditEntryList> {
  const { organizationId, timezone } = await requireModuleAccess("audit-logs");
  const rows = await prisma.auditLog.findMany({
    ...rowsOfWindow(window),
    where: {
      organizationId,
      action,
      createdAt: createdAtRange({ from, to }, timezone),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      createdAt: true,
      action: true,
      entityType: true,
      entityId: true,
      impersonatedBy: true,
      user: { select: { name: true } },
    },
  });
  const { items, hasMore } = toOffsetPage(rows, window);
  const impersonators = await loadImpersonators(items);
  return {
    items: items.map(({ createdAt, impersonatedBy, user, ...entry }) => ({
      ...entry,
      createdAt: createdAt.toISOString(),
      actor: actorText(user, impersonators.get(impersonatedBy ?? "")),
    })),
    hasMore,
  };
}
