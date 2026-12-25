import type { AuditChannel } from "@/shared/lib/audit";
import type { AuditLogPageSize } from "./audit-log.types";

export const AUDIT_LOG_TABS = ["organization", "accounts"] as const;

export type AuditLogTab = (typeof AUDIT_LOG_TABS)[number];

export const ACCOUNT_ONLY_AUDIT_ACTIONS = [
  "user.role_changed",
  "account.profile_updated",
  "account.password_changed",
  "account.two_factor_enabled",
  "account.two_factor_disabled",
  "account.backup_codes_regenerated",
  "account.backup_code_used",
] as const;

export const ACCOUNT_AUDIT_ACTIONS = [
  ...ACCOUNT_ONLY_AUDIT_ACTIONS,
  "user.suspended",
  "user.unsuspended",
  "user.sessions_revoked",
  "user.password_reset_sent",
  "user.removed",
  "user.two_factor_reset",
] as const;

export interface AccountAuditLogFilters {
  tab: AuditLogTab;
  page: number;
  pageSize: AuditLogPageSize;
  action?: string;
  subjectUserId?: string;
  from?: string;
  to?: string;
}

export interface AccountAuditLogPerson {
  id: string;
  name: string;
}

export interface AccountAuditLogImpersonator {
  id: string;
  name: string | null;
}

export interface AccountAuditLogRow {
  id: string;
  createdAt: Date;
  action: string;
  subject: AccountAuditLogPerson | null;
  actor: AccountAuditLogPerson | null;
  impersonator: AccountAuditLogImpersonator | null;
  oldData: unknown;
  newData: unknown;
  channel: AuditChannel;
}
