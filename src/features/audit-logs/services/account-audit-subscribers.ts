import { accountAuditOrigin, trackAudit } from "@/shared/lib/audit";
import { defineSubscribers } from "@/shared/lib/events/define-events";

export const accountAuditSubscribers = defineSubscribers({
  "account.profile-updated": {
    id: "audit-logs.account-profile-updated",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "account.profile_updated",
        newData: { fields: event.payload.fields },
      });
    },
  },
  "account.password-changed": {
    id: "audit-logs.account-password-changed",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "account.password_changed",
        newData: {
          method: event.payload.method,
          otherSessionsRevoked: event.payload.otherSessionsRevoked,
        },
      });
    },
  },
  "users.role-changed": {
    id: "audit-logs.account-role-changed",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "user.role_changed",
        oldData: { role: event.payload.previousRole },
        newData: { role: event.payload.role },
      });
    },
  },
  "users.banned": {
    id: "audit-logs.account-suspended",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "user.suspended",
        newData: {
          reason: event.payload.reason,
          expiresAt: event.payload.expiresAt,
        },
      });
    },
  },
  "users.unbanned": {
    id: "audit-logs.account-unsuspended",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "user.unsuspended",
      });
    },
  },
  "users.sessions-revoked": {
    id: "audit-logs.account-sessions-revoked",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "user.sessions_revoked",
      });
    },
  },
  "users.password-reset-sent": {
    id: "audit-logs.account-password-reset-sent",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: event.payload.userId,
        action: "user.password_reset_sent",
      });
    },
  },
  "users.removed": {
    id: "audit-logs.account-removed",
    run: async (event) => {
      await trackAudit({
        ...accountAuditOrigin(event),
        subjectUserId: null,
        removedUserId: event.payload.userId,
        action: "user.removed",
        newData: { userId: event.payload.userId },
      });
    },
  },
});
