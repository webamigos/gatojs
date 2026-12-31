import { auditActor, trackAudit } from "@/shared/lib/audit";
import type { CommandContext } from "@/shared/lib/commands/define-command";
import { prisma } from "@/shared/lib/prisma";
import {
  runForOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { savedFlagValues } from "./saved-flag-values";

export type FlagTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export interface AuditedChange {
  oldData: Record<string, unknown>;
  newData: Record<string, unknown> | null;
}

interface FlagChange {
  key: string;
  context: CommandContext;
  auditedOrganizationId: string;
  change(tx: FlagTransaction): Promise<AuditedChange | null>;
}

const LOCK_NAME = "feature-flags.change";

async function lockFlag(tx: FlagTransaction, key: string): Promise<void> {
  await withoutTenantScope(
    "feature-flags: changes of one flag wait for each other",
    () =>
      tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK_NAME}), hashtext(${key}))`,
  );
}

export async function saveFlagChange({
  key,
  context,
  auditedOrganizationId,
  change,
}: FlagChange): Promise<OperationResult<{ key: string }>> {
  const changed = await prisma.$transaction(async (tx) => {
    await lockFlag(tx, key);
    return change(tx);
  });
  if (changed !== null) {
    savedFlagValues().forget();
    await runForOrganization(
      auditedOrganizationId,
      "feature-flags: the audit entry belongs to the organization of the value",
      () =>
        trackAudit({
          ...auditActor(context),
          organizationId: auditedOrganizationId,
          action: "feature-flag.changed",
          entityType: "feature-flag",
          entityId: key,
          ...changed,
        }),
    );
  }
  return { success: true, data: { key } };
}
