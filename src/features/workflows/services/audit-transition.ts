import {
  auditActor,
  trackAudit,
  type OrganizationAuditEvent,
} from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import type { StatusTransition } from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import { existingUserId, isJob, type TransitionActor } from "./actor";

type AuditOrigin = Omit<
  OrganizationAuditEvent,
  "action" | "entityType" | "entityId" | "oldData" | "newData"
>;

async function auditOrigin(actor: TransitionActor): Promise<AuditOrigin> {
  if (!isJob(actor)) {
    return auditActor(actor);
  }
  const { organizationId, serviceMode } = actor;
  return {
    organizationId,
    serviceMode,
    actorUserId: await existingUserId(prisma, actor),
    channel: "SYSTEM",
  };
}

export async function auditTransition(
  { key }: Workflow,
  actor: TransitionActor,
  { recordId, transition, from, to }: StatusTransition,
): Promise<void> {
  await trackAudit({
    ...(await auditOrigin(actor)),
    action: "workflow.status_changed",
    entityType: key,
    entityId: recordId,
    oldData: { status: from },
    newData: { status: to, transition },
  });
}
