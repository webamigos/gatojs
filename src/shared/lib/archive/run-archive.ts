import { auditActor, trackAudit } from "@/shared/lib/audit";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import type { ArchivedRecord, ArchiveInput } from "./archive.schemas";
import { checkArchiveReason } from "./archive-reason";
import {
  archiveRecord,
  recordKey,
  refusal,
  restoreRecord,
  type ArchiveChange,
  type ArchiveTransaction,
} from "./archive-record";
import type { ArchiveDefinition } from "./define-archive";

export type WithinArchive = (
  tx: ArchiveTransaction,
  change: ArchiveChange,
) => Promise<void>;

export async function runArchive(
  definition: ArchiveDefinition,
  context: OrgContext,
  { recordId, reason: text }: ArchiveInput,
  within: WithinArchive,
): Promise<OperationResult<ArchivedRecord>> {
  const checked = checkArchiveReason(definition.reason, text);
  if ("code" in checked) {
    throw refusal(checked.code);
  }
  const key = recordKey(context, recordId);
  const { reason } = checked;
  const archivedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await archiveRecord(tx, definition, key, {
      archivedAt,
      archivedById: context.userId,
      reason,
    });
    await within(tx, { recordId, archivedAt, reason });
  });
  await trackAudit({
    ...auditActor(context),
    action: "record.archived",
    entityType: definition.key,
    entityId: recordId,
    ...(reason === null ? {} : { newData: { reason } }),
  });
  return { success: true, data: { recordId } };
}

export async function runRestore(
  definition: ArchiveDefinition,
  context: OrgContext,
  { recordId }: ArchiveInput,
  within: WithinArchive,
): Promise<OperationResult<ArchivedRecord>> {
  const key = recordKey(context, recordId);
  await prisma.$transaction(async (tx) => {
    const ended = await restoreRecord(tx, definition, key);
    await within(tx, { recordId, ...ended });
  });
  await trackAudit({
    ...auditActor(context),
    action: "record.restored",
    entityType: definition.key,
    entityId: recordId,
  });
  return { success: true, data: { recordId } };
}
