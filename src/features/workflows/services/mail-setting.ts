import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { WorkflowTransaction } from "../define-workflow";
import type { EnteredWindow } from "./digest-window";

type Person = Pick<OrgContext, "organizationId" | "userId">;

// WHY: a Prisma upsert cannot depend on the stored value; this insert waits for a parallel one
// and does nothing after it, so the conditional update always finds one row.
async function insertSetting(
  tx: WorkflowTransaction,
  { organizationId, userId }: Person,
  enabled: boolean,
): Promise<boolean> {
  const { count } = await tx.workflowMailSetting.createMany({
    data: [{ organizationId, userId, enabled }],
    skipDuplicates: true,
  });
  return count === 1;
}

export async function switchWaitingMail(
  tx: WorkflowTransaction,
  { organizationId, userId }: Person,
  enabled: boolean,
): Promise<{ changed: boolean }> {
  if (await insertSetting(tx, { organizationId, userId }, enabled)) {
    return { changed: !enabled };
  }
  const { count } = await tx.workflowMailSetting.updateMany({
    where: { organizationId, userId, enabled: !enabled },
    data: enabled ? { enabled, lastSentAt: new Date() } : { enabled },
  });
  return { changed: count === 1 };
}

export async function moveLastSent(
  tx: WorkflowTransaction,
  { organizationId, userId }: Person,
  { lastSentAt, until }: Pick<EnteredWindow, "lastSentAt" | "until">,
): Promise<boolean> {
  await insertSetting(tx, { organizationId, userId }, true);
  const { count } = await tx.workflowMailSetting.updateMany({
    where: { organizationId, userId, enabled: true, lastSentAt },
    data: { lastSentAt: until },
  });
  return count === 1;
}
