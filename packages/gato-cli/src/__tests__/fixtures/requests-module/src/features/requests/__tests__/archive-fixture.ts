import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

export const audits: AuditEvent[] = [];

export const received: AnyDomainEvent[] = [];

function recorderOf(event: string) {
  return {
    id: `requests.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordArchiveTraces(): void {
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "requests",
    value: {
      "requests.archived": recorderOf("archived"),
      "requests.restored": recorderOf("restored"),
    },
  });
}

export function forgetArchiveTraces(): void {
  audits.length = 0;
  received.length = 0;
}

interface StoredArchive {
  status: string;
  number: string;
  title: string;
  archivedAt: string | null;
  archivedById: string | null;
  archiveReason: string | null;
}

export async function storedArchive(
  id: string,
): Promise<StoredArchive | undefined> {
  const [row] = await withoutTenantScope(
    "test assertion",
    () =>
      prisma.$queryRaw<StoredArchive[]>`
        SELECT status, number, title,
          to_char(archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS "archivedAt",
          archived_by_id::text AS "archivedById",
          archive_reason AS "archiveReason"
        FROM requests WHERE id = ${id}::uuid`,
  );
  return row;
}

export async function seedArchive(
  id: string,
  archive: {
    archivedAt: string | null;
    archivedById: string | null;
    reason?: string;
  },
): Promise<void> {
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE requests
        SET archived_at = ${archive.archivedAt}::timestamptz,
            archived_by_id = ${archive.archivedById}::uuid,
            archive_reason = ${archive.reason ?? null}
        WHERE id = ${id}::uuid`,
  );
}

export async function seedItem(input: {
  organizationId: string;
  requestId: string;
  title: string;
  archivedAt?: Date;
  archivedById?: string;
}): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.requestItem.create({ data: input }),
  );
}

export async function seedItemArchive(
  title: string,
  archive: { archivedAt: string; archivedById: string },
): Promise<void> {
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE request_items
        SET archived_at = ${archive.archivedAt}::timestamptz,
            archived_by_id = ${archive.archivedById}::uuid
        WHERE title = ${title}`,
  );
}

export async function itemArchivers(
  requestId: string,
): Promise<{ title: string; archivedById: string | null }[]> {
  return withoutTenantScope(
    "test assertion",
    () =>
      prisma.$queryRaw<{ title: string; archivedById: string | null }[]>`
        SELECT title, archived_by_id::text AS "archivedById"
        FROM request_items WHERE request_id = ${requestId}::uuid ORDER BY title`,
  );
}

export async function storedItems(
  requestId: string,
): Promise<{ title: string; archivedAt: string | null }[]> {
  return withoutTenantScope(
    "test assertion",
    () =>
      prisma.$queryRaw<{ title: string; archivedAt: string | null }[]>`
        SELECT title,
          to_char(archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS "archivedAt"
        FROM request_items WHERE request_id = ${requestId}::uuid ORDER BY title`,
  );
}
