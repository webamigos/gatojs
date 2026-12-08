import { trackAudit, type AuditEvent } from "@/shared/lib/audit";
import {
  defineSubscribers,
  type DomainEvent,
} from "@/shared/lib/events/define-events";

function auditOrigin(
  event: DomainEvent,
): Pick<AuditEvent, "organizationId" | "actorUserId" | "serviceMode"> {
  return {
    organizationId: event.organizationId,
    actorUserId: event.actorUserId,
    serviceMode: event.serviceMode,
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
  "users.banned": {
    id: "audit-logs.user-suspended",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "user.suspended",
        entityType: "user",
        entityId: event.payload.userId,
        newData: {
          reason: event.payload.reason,
          expiresAt: event.payload.expiresAt,
        },
      });
    },
  },
  "users.unbanned": {
    id: "audit-logs.user-unsuspended",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "user.unsuspended",
        entityType: "user",
        entityId: event.payload.userId,
      });
    },
  },
  "users.sessions-revoked": {
    id: "audit-logs.user-sessions-revoked",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "user.sessions_revoked",
        entityType: "user",
        entityId: event.payload.userId,
      });
    },
  },
  "users.removed": {
    id: "audit-logs.user-removed",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "user.removed",
        entityType: "user",
        entityId: event.payload.userId,
      });
    },
  },
  "users.password-reset-sent": {
    id: "audit-logs.user-password-reset-sent",
    run: async (event) => {
      await trackAudit({
        ...auditOrigin(event),
        action: "user.password_reset_sent",
        entityType: "user",
        entityId: event.payload.userId,
      });
    },
  },
});
