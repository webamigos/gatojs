import { auditSinks } from "@/server-registry.generated";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { currentRequestPrincipal } from "@/shared/lib/auth/request-principal";
import type { UserDomainEvent } from "@/shared/lib/events/define-events";
import { collectAudit, currentImport } from "@/shared/lib/import/import-scope";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import { logger } from "@/shared/lib/logger";
import { storableData } from "@/shared/lib/storable-data";

export type AuditChannel = "WEB" | "API" | "SYSTEM" | "MCP";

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
  correlationId?: string;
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

type PrincipalAuditOrigin = Pick<
  OrganizationAuditEvent,
  "channel" | "credentialId" | "correlationId"
>;

function principalAuditOrigin(): PrincipalAuditOrigin {
  const principal = currentRequestPrincipal();
  if (principal === null) {
    return {};
  }
  return {
    channel: "MCP",
    credentialId: principal.credentialId,
    correlationId: principal.correlationId,
  };
}

export function auditActor(
  context: OrgContext,
): Pick<
  OrganizationAuditEvent,
  "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy"
> &
  PrincipalAuditOrigin {
  return {
    organizationId: context.organizationId,
    actorUserId: context.userId,
    serviceMode: context.serviceMode,
    impersonatedBy: context.impersonatedBy,
    ...principalAuditOrigin(),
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

function withDefaultOrigin(event: AuditEvent): AuditEvent {
  if (event.channel !== undefined) {
    return event;
  }
  const origin = principalAuditOrigin();
  if (origin.channel === undefined) {
    return isInJobScope() || currentImport() !== undefined
      ? { ...event, channel: "SYSTEM" }
      : event;
  }
  return isAccountAuditEvent(event)
    ? { ...event, channel: origin.channel }
    : { ...event, ...origin };
}

function withStorableData(event: AuditEvent): AuditEvent {
  const oldData = storableData(event.oldData);
  const newData = storableData(event.newData);
  return Object.is(oldData, event.oldData) && Object.is(newData, event.newData)
    ? event
    : { ...event, oldData, newData };
}

async function writeToSinks(
  event: AuditEvent,
  sinks: readonly AuditSink[],
): Promise<void> {
  for (const sink of sinks) {
    try {
      await sink(withStorableData(event));
    } catch (error) {
      logger.error("trackAudit failed", {
        action: event.action,
        ...auditedOwner(event),
        error,
      });
    }
  }
}

export async function trackAudit(
  event: AuditEvent,
  sinks: readonly AuditSink[] = auditSinks,
): Promise<void> {
  const delivered = withDefaultOrigin(event);
  const runningImport = currentImport();
  if (runningImport === undefined) {
    return writeToSinks(delivered, sinks);
  }
  collectAudit(runningImport, () => writeToSinks(delivered, sinks));
}
