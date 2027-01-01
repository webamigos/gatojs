import {
  auditActor,
  type AuditChannel,
  trackAudit,
  type OrganizationAuditEvent,
} from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import type { StatusTransition } from "../contracts/transition.schemas";
import type { Workflow } from "../define-workflow";
import {
  existingUserId,
  isExternal,
  isJob,
  type TransitionActor,
} from "./actor";
import type { AppliedTransition } from "./apply-transition";

type AuditOrigin = Omit<
  OrganizationAuditEvent,
  "action" | "entityType" | "entityId" | "oldData" | "newData"
>;

export type TransitionAuditChannel = Extract<AuditChannel, "SYSTEM">;

function auditOrigin(
  actor: TransitionActor,
  actorUserId: string | null,
): AuditOrigin {
  if (isExternal(actor)) {
    const { organizationId } = actor;
    return { organizationId, actorUserId: null, channel: "WEB" };
  }
  if (!isJob(actor)) {
    return auditActor(actor);
  }
  const { organizationId, serviceMode } = actor;
  return { organizationId, serviceMode, actorUserId, channel: "SYSTEM" };
}

export async function auditAppliedTransition(
  { key }: Workflow,
  actor: TransitionActor,
  {
    change: { recordId, transition, from, to },
    actorUserId,
  }: AppliedTransition,
  channel?: TransitionAuditChannel,
): Promise<void> {
  await trackAudit({
    ...auditOrigin(actor, actorUserId),
    ...(channel !== undefined && { channel }),
    action:
      from === to ? "workflow.approval_recorded" : "workflow.status_changed",
    entityType: key,
    entityId: recordId,
    oldData: { status: from },
    newData: {
      status: to,
      transition,
      ...(isExternal(actor) && { source: "external" }),
    },
  });
}

export async function auditTransition(
  workflow: Workflow,
  actor: TransitionActor,
  change: StatusTransition,
): Promise<void> {
  const actorUserId = await existingUserId(prisma, actor);
  await auditAppliedTransition(workflow, actor, { change, actorUserId });
}
