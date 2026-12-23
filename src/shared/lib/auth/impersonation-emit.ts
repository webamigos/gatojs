import { emitEvent } from "@/shared/lib/events/emit-event";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  buildImpersonationStarted,
  buildImpersonationStopped,
  type ImpersonationEmit,
  type ImpersonationSession,
  type OrganizationImpersonationSession,
} from "./impersonation-events";

type ImpersonationPhase = "started" | "stopped";

async function actorHasMembership(
  organizationId: string,
  actorUserId: string,
): Promise<boolean> {
  const memberships = await prisma.member.count({
    where: { organizationId, userId: actorUserId },
  });
  return memberships > 0;
}

function logPhase(phase: ImpersonationPhase, emit: ImpersonationEmit): void {
  const { origin, payload } = emit;
  const common = {
    actorUserId: origin.actorUserId,
    targetUserId: payload.targetUserId,
    organizationId: origin.organizationId,
  };
  if ("durationSeconds" in payload) {
    logger.info("[AUTH] impersonation stopped", {
      ...common,
      durationSeconds: payload.durationSeconds,
    });
    return;
  }
  logger.info(`[AUTH] impersonation ${phase}`, common);
}

async function announceImpersonation(
  phase: ImpersonationPhase,
  session: OrganizationImpersonationSession,
): Promise<void> {
  const membership = await actorHasMembership(
    session.activeOrganizationId,
    session.impersonatedBy,
  );
  const emit =
    phase === "started"
      ? buildImpersonationStarted(session, membership)
      : buildImpersonationStopped(session, new Date(), membership);
  logPhase(phase, emit);
  await emitEvent(emit.origin, emit.name, emit.payload);
}

function inOrganizationOfTarget(
  organizationId: string,
  fn: () => Promise<void>,
): Promise<void> {
  return withoutTenantScope(
    "auth: impersonation belongs to the target's organization",
    () => runInRequestOrganization({ organizationId }, fn),
  );
}

export async function recordImpersonation(
  phase: ImpersonationPhase,
  session: ImpersonationSession,
): Promise<void> {
  const { activeOrganizationId } = session;
  if (!activeOrganizationId) {
    logger.error("[AUTH] impersonation event skipped", {
      phase,
      sessionId: session.id,
      reason: "no active organization",
    });
    return;
  }
  try {
    await inOrganizationOfTarget(activeOrganizationId, () =>
      announceImpersonation(phase, { ...session, activeOrganizationId }),
    );
  } catch (error) {
    logger.error("[AUTH] impersonation event failed", {
      phase,
      sessionId: session.id,
      error,
    });
  }
}
