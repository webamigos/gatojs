import type {
  EventPayload,
  OrganizationEventOrigin,
} from "@/shared/lib/events/define-events";

export interface ImpersonationSession {
  id: string;
  userId: string;
  impersonatedBy: string;
  impersonationReason?: string | null;
  activeOrganizationId?: string | null;
  createdAt: Date;
  expiresAt: Date;
}

export interface OrganizationImpersonationSession extends ImpersonationSession {
  activeOrganizationId: string;
}

type ImpersonationEventName =
  "users.impersonation-started" | "users.impersonation-stopped";

export type ImpersonationEmit = {
  [N in ImpersonationEventName]: {
    origin: OrganizationEventOrigin;
    name: N;
    payload: EventPayload<N>;
  };
}[ImpersonationEventName];

function originOf(
  session: ImpersonationSession,
  organizationId: string,
  actorMembership: boolean,
): OrganizationEventOrigin {
  return {
    organizationId,
    actorUserId: session.impersonatedBy,
    serviceMode: !actorMembership,
  };
}

export function buildImpersonationStarted(
  session: OrganizationImpersonationSession,
  actorMembership: boolean,
): ImpersonationEmit;
export function buildImpersonationStarted(
  session: ImpersonationSession,
  actorMembership: boolean,
): ImpersonationEmit | null;
export function buildImpersonationStarted(
  session: ImpersonationSession,
  actorMembership: boolean,
): ImpersonationEmit | null {
  if (!session.activeOrganizationId) {
    return null;
  }
  return {
    origin: originOf(session, session.activeOrganizationId, actorMembership),
    name: "users.impersonation-started",
    payload: {
      targetUserId: session.userId,
      reason: session.impersonationReason ?? "",
      sessionId: session.id,
      expiresAt: session.expiresAt.toISOString(),
    },
  };
}

export function buildImpersonationStopped(
  session: OrganizationImpersonationSession,
  now: Date,
  actorMembership: boolean,
): ImpersonationEmit;
export function buildImpersonationStopped(
  session: ImpersonationSession,
  now: Date,
  actorMembership: boolean,
): ImpersonationEmit | null;
export function buildImpersonationStopped(
  session: ImpersonationSession,
  now: Date,
  actorMembership: boolean,
): ImpersonationEmit | null {
  if (!session.activeOrganizationId) {
    return null;
  }
  return {
    origin: originOf(session, session.activeOrganizationId, actorMembership),
    name: "users.impersonation-stopped",
    payload: {
      targetUserId: session.userId,
      sessionId: session.id,
      durationSeconds: Math.floor(
        (now.getTime() - session.createdAt.getTime()) / 1000,
      ),
      endedBy: "actor",
    },
  };
}
