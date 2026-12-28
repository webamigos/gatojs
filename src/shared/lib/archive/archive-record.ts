import type { OrgContext } from "@/shared/lib/auth/org-context";
import { withinMillisecond } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import type { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { anyArchiveState } from "./archive-state";
import type { ArchiveDefinition } from "./define-archive";

export type ArchiveTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export interface ArchiveChange {
  recordId: string;
  archivedAt: Date;
  reason: string | null;
}

interface RecordKey {
  id: string;
  organizationId: string;
}

interface StoredArchive {
  archivedAt: Date | null;
  archiveReason?: string | null;
}

interface ArchiveDelegate {
  findFirst(args: {
    where: RecordKey & { archivedAt: typeof anyArchiveState };
    select: { archivedAt: true; archiveReason?: true };
  }): Promise<StoredArchive | null>;
  updateMany(args: {
    where: RecordKey & { archivedAt: { gte: Date; lt: Date } | null };
    data: StoredArchive & { archivedById: string | null };
  }): Promise<{ count: number }>;
}

export function refusal(code: string): DomainError {
  return new DomainError(code, { code });
}

// WHY: Prisma drops an undefined condition, so a missing id would match every record.
export function recordKey(
  { organizationId }: OrgContext,
  id: string,
): RecordKey {
  if (!isId(id)) {
    throw refusal("core.record-not-found");
  }
  return { id, organizationId };
}

function delegateOf(
  tx: ArchiveTransaction,
  { model }: ArchiveDefinition,
): ArchiveDelegate {
  const name: string = model;
  const delegate = name.charAt(0).toLowerCase() + name.slice(1);
  return tx[delegate as keyof ArchiveTransaction] as unknown as ArchiveDelegate;
}

function whenReasonIsUsed<Value>(
  { reason }: ArchiveDefinition,
  archiveReason: Value,
): { archiveReason?: Value } {
  return reason === undefined ? {} : { archiveReason };
}

async function readArchive(
  tx: ArchiveTransaction,
  definition: ArchiveDefinition,
  key: RecordKey,
): Promise<StoredArchive> {
  const record = await delegateOf(tx, definition).findFirst({
    where: { ...key, archivedAt: anyArchiveState },
    select: {
      archivedAt: true,
      ...whenReasonIsUsed(definition, true as const),
    },
  });
  if (record === null) {
    throw refusal("core.record-not-found");
  }
  return record;
}

export async function archiveRecord(
  tx: ArchiveTransaction,
  definition: ArchiveDefinition,
  key: RecordKey,
  archive: { archivedAt: Date; archivedById: string; reason: string | null },
): Promise<void> {
  const { archivedAt, archivedById, reason } = archive;
  const { count } = await delegateOf(tx, definition).updateMany({
    where: { ...key, archivedAt: null },
    data: {
      archivedAt,
      archivedById,
      ...whenReasonIsUsed(definition, reason),
    },
  });
  if (count === 0) {
    await readArchive(tx, definition, key);
    throw refusal("core.already-archived");
  }
}

export async function restoreRecord(
  tx: ArchiveTransaction,
  definition: ArchiveDefinition,
  key: RecordKey,
): Promise<{ archivedAt: Date; reason: string | null }> {
  const { archivedAt, archiveReason = null } = await readArchive(
    tx,
    definition,
    key,
  );
  if (archivedAt === null) {
    throw refusal("core.not-archived");
  }
  const { count } = await delegateOf(tx, definition).updateMany({
    where: { ...key, archivedAt: withinMillisecond(archivedAt) },
    data: {
      archivedAt: null,
      archivedById: null,
      ...whenReasonIsUsed(definition, null),
    },
  });
  if (count === 0) {
    throw refusal("core.not-archived");
  }
  return { archivedAt, reason: archiveReason };
}
