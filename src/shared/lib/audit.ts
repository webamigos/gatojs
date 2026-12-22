import { auditSinks } from "@/server-registry.generated";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { UserDomainEvent } from "@/shared/lib/events/define-events";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import { logger } from "@/shared/lib/logger";

export type AuditChannel = "WEB" | "API" | "SYSTEM";

export interface OrganizationAuditEvent {
  organizationId: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldData?: unknown;
  newData?: unknown;
  channel?: AuditChannel;
  credentialId?: string | null;
  serviceMode?: boolean;
  impersonatedBy?: string | null;
}

export interface AccountAuditEvent {
  organizationId: null;
  subjectUserId: string | null;
  removedUserId?: string;
  actorUserId: string | null;
  impersonatedBy?: string | null;
  action: string;
  oldData?: unknown;
  newData?: unknown;
  channel?: AuditChannel;
}

export type AuditEvent = OrganizationAuditEvent | AccountAuditEvent;

export type AuditSink = (event: AuditEvent) => Promise<void>;

export function isAccountAuditEvent(
  event: AuditEvent,
): event is AccountAuditEvent {
  return event.organizationId === null;
}

export function auditActor(
  context: OrgContext,
): Pick<
  OrganizationAuditEvent,
  "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy"
> {
  return {
    organizationId: context.organizationId,
    actorUserId: context.userId,
    serviceMode: context.serviceMode,
    impersonatedBy: context.impersonatedBy,
  };
}

export function accountAuditOrigin(
  event: UserDomainEvent,
): Pick<
  AccountAuditEvent,
  "organizationId" | "actorUserId" | "impersonatedBy"
> {
  return {
    organizationId: null,
    actorUserId: event.actorUserId,
    impersonatedBy: event.impersonatedBy,
  };
}

function auditedOwner(event: AuditEvent) {
  return isAccountAuditEvent(event)
    ? {
        organizationId: null,
        subjectUserId: event.subjectUserId ?? event.removedUserId ?? null,
      }
    : { organizationId: event.organizationId };
}

export async function trackAudit(
  event: AuditEvent,
  sinks: readonly AuditSink[] = auditSinks,
): Promise<void> {
  const channel = event.channel ?? (isInJobScope() ? "SYSTEM" : undefined);
  const delivered = channel === undefined ? event : { ...event, channel };
  for (const sink of sinks) {
    try {
      await sink(delivered);
    } catch (error) {
      logger.error("trackAudit failed", {
        action: event.action,
        ...auditedOwner(event),
        error,
      });
    }
  }
}
