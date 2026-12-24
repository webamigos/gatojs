import { trackAudit, type OrganizationAuditEvent } from "@/shared/lib/audit";
import {
  defineSubscribers,
  type DomainEvent,
} from "@/shared/lib/events/define-events";

function auditOrigin(
  event: DomainEvent,
): Pick<
  OrganizationAuditEvent,
  "organizationId" | "actorUserId" | "serviceMode" | "impersonatedBy"
> {
  return {
    organizationId: event.organizationId,
    actorUserId: event.actorUserId,
    serviceMode: event.serviceMode,
    impersonatedBy: event.impersonatedBy,
  };
}

export const organizationAuditSubscribers = defineSubscribers({
  "users.invited": {
    id: "audit-logs.member-invited",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "member.invited",
        entityType: "invitation",
        entityId: event.payload.invitationId,
        newData: { email: event.payload.email, role: event.payload.role },
      });
    },
  },
  "users.invitation-canceled": {
    id: "audit-logs.invitation-canceled",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "invitation.canceled",
        entityType: "invitation",
        entityId: event.payload.invitationId,
      });
    },
  },
  "users.invitation-resent": {
    id: "audit-logs.invitation-resent",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "invitation.resent",
        entityType: "invitation",
        entityId: event.payload.invitationId,
        newData: { email: event.payload.email, role: event.payload.role },
      });
    },
  },
  "users.invitation-accepted": {
    id: "audit-logs.invitation-accepted",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "invitation.accepted",
        entityType: "invitation",
        entityId: event.payload.invitationId,
      });
    },
  },
  "organizations.member-role-changed": {
    id: "audit-logs.member-role-changed",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "member.role_changed",
        entityType: "member",
        entityId: event.payload.memberId,
        oldData: { role: event.payload.previousRole },
        newData: { role: event.payload.role },
      });
    },
  },
  "organizations.member-removed": {
    id: "audit-logs.member-removed",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "member.removed",
        entityType: "member",
        entityId: event.payload.memberId,
        oldData: { userId: event.payload.userId, role: event.payload.role },
      });
    },
  },
  "organizations.timezone-changed": {
    id: "audit-logs.organization-timezone-changed",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: event.organizationId,
        oldData: { timezone: event.payload.previous },
        newData: { timezone: event.payload.timezone },
      });
    },
  },
  "users.impersonation-started": {
    id: "audit-logs.impersonation-started",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "impersonation.started",
        entityType: "user",
        entityId: event.payload.targetUserId,
        newData: {
          targetUserId: event.payload.targetUserId,
          reason: event.payload.reason,
          expiresAt: event.payload.expiresAt,
        },
      });
    },
  },
  "users.impersonation-stopped": {
    id: "audit-logs.impersonation-stopped",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "impersonation.stopped",
        entityType: "user",
        entityId: event.payload.targetUserId,
        newData: {
          targetUserId: event.payload.targetUserId,
          durationSeconds: event.payload.durationSeconds,
        },
      });
    },
  },
});
