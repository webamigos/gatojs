import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "audit-logs",
  nav: [
    {
      id: "audit-logs.list",
      href: "/audit-log",
      labelKey: "nav",
      icon: "scroll-text",
      order: 90,
    },
  ],
  routePrefixes: ["/audit-log"],
  roles: ["owner", "admin"],
  permissions: {
    "audit-logs.export": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-export",
    },
  },
  auditActions: [
    { action: "organization.entered", labelKey: "action-organization-entered" },
    { action: "member.invited", labelKey: "action-member-invited" },
    { action: "invitation.canceled", labelKey: "action-invitation-canceled" },
    { action: "invitation.resent", labelKey: "action-invitation-resent" },
    { action: "invitation.accepted", labelKey: "action-invitation-accepted" },
    { action: "member.role_changed", labelKey: "action-member-role-changed" },
    { action: "member.removed", labelKey: "action-member-removed" },
    { action: "record.archived", labelKey: "action-record-archived" },
    { action: "record.restored", labelKey: "action-record-restored" },
    { action: "audit-log.pruned", labelKey: "action-audit-log-pruned" },
    {
      action: "organization.timezone_changed",
      labelKey: "action-organization-timezone-changed",
    },
    { action: "user.suspended", labelKey: "action-user-suspended" },
    { action: "user.unsuspended", labelKey: "action-user-unsuspended" },
    {
      action: "user.sessions_revoked",
      labelKey: "action-user-sessions-revoked",
    },
    {
      action: "user.password_reset_sent",
      labelKey: "action-user-password-reset-sent",
    },
    { action: "user.removed", labelKey: "action-user-removed" },
    { action: "user.role_changed", labelKey: "action-user-role-changed" },
    {
      action: "account.profile_updated",
      labelKey: "action-account-profile-updated",
    },
    {
      action: "account.password_changed",
      labelKey: "action-account-password-changed",
    },
    {
      action: "account.two_factor_enabled",
      labelKey: "action-account-two-factor-enabled",
    },
    {
      action: "account.two_factor_disabled",
      labelKey: "action-account-two-factor-disabled",
    },
    {
      action: "account.backup_codes_regenerated",
      labelKey: "action-account-backup-codes-regenerated",
    },
    {
      action: "account.backup_code_used",
      labelKey: "action-account-backup-code-used",
    },
    {
      action: "user.two_factor_reset",
      labelKey: "action-user-two-factor-reset",
    },
    {
      action: "impersonation.started",
      labelKey: "action-impersonation-started",
    },
    {
      action: "impersonation.stopped",
      labelKey: "action-impersonation-stopped",
    },
  ],
});
