export const DEVTOOLS_KINDS = [
  "command",
  "event",
  "context",
  "permission",
  "query",
  "tenant-scope",
  "request",
  "log",
  "slot",
  "override",
] as const;

export type DevtoolsCoreKind = (typeof DEVTOOLS_KINDS)[number];

export function isCoreKind(kind: unknown): kind is DevtoolsCoreKind {
  return (DEVTOOLS_KINDS as readonly unknown[]).includes(kind);
}

export interface DevtoolsEntry {
  seq: number;
  at: string;
  session: string | null;
  requestId: string | null;
  page: string | null;
  kind: string;
  module: string | null;
  durationMs: number | null;
  data: unknown;
}

export interface TruncatedData {
  truncated: true;
  bytes: number;
  preview: string;
}

export function isTruncatedData(value: unknown): value is TruncatedData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.truncated === true &&
    typeof record.bytes === "number" &&
    typeof record.preview === "string"
  );
}

export interface CommandEntryData {
  key: string;
  module: string;
  access: "module" | "global-admin" | "session" | "self";
  permission: string | null;
  input: unknown;
  confirmationPassed: boolean;
  serviceMode: boolean;
  steps: { name: string; durationMs: number; changed?: boolean }[];
  success: boolean;
  code: string | null;
  error: string | null;
  thrown: { name: string; message: string } | null;
  failedAt: string | null;
  organizationId: string | null;
  userId: string | null;
}

export interface EventEntryData {
  id: string | null;
  name: string;
  organizationId: string | null;
  actorUserId: string | null;
  serviceMode: boolean;
  impersonatedBy: string | null;
  payload: unknown;
  depth: number;
  rejected:
    | "unknown-event"
    | "scope-mismatch"
    | "invalid-payload"
    | "depth-exceeded"
    | null;
  subscribers: {
    id: string;
    module: string;
    durationMs: number;
    outcome: "ok" | "error" | "queued";
    error?: { name: string; message: string };
    job?: string;
  }[];
}

export interface ContextEntryData {
  outcome: "ok" | "no-organization";
  userId: string | null;
  organizationId: string | null;
  orgRole: string | null;
  memberRole: string | null;
  roleKnown: boolean;
  userRole: string | null;
  serviceMode: boolean;
}

export interface PermissionEntryData {
  source:
    | "can"
    | "canAccessModule"
    | "requireModuleAccess"
    | "checkModuleAccess"
    | "requirePermission"
    | "checkPermission";
  key: string;
  userRole: string;
  orgRole: string | null;
  memberRole: string | null;
  allowed: boolean;
  reason:
    | "global-admin"
    | "default-roles"
    | "role-grant"
    | "no-org-role"
    | "module-public"
    | "module-roles"
    | "admin-only"
    | "multi-org-roles"
    | "unknown-permission"
    | "module-unknown";
}

export interface QueryEntryData {
  sql: string;
  durationMs: number;
  target: string | null;
  params?: unknown;
}

export interface TenantScopeEntryData {
  model: string;
  operation: string;
  outcome: "refused" | "bypass" | "warned";
  reason: string | null;
}

export interface RequestEntryData {
  method: string;
  path: string;
  route: string | null;
  status: number | null;
  type: "page" | "rsc" | "action" | "route-handler" | "other";
  actionId: string | null;
}

export interface LogEntryData {
  level: "debug" | "info" | "warn" | "error";
  message: string;
  attributes: Record<string, unknown>;
}

export interface SlotEntryData {
  slot: string;
  contributions: {
    id: string;
    rendered: boolean;
    reason: "module-disabled" | "not-visible" | "roles" | "load-failed" | null;
  }[];
}

export interface OverrideEntryData {
  handle: string;
  source: string | null;
  outcome: "applied" | "core" | "fallback";
}

export interface MailEntryData {
  templateId: string | null;
  to: string;
  subject: string;
  locale: string;
  delivery: "direct" | "queued" | "console";
  transport: string | null;
  organizationId: string | null;
  sensitive: boolean;
  html: string | null;
  attachments: { filename: string; contentType: string }[];
  error: string | null;
}

export interface ServiceCallEntryData {
  service: string;
  method: string;
  path: string;
  status: number | null;
  code: string | null;
  problem: string | null;
  attempts: number;
  durationMs: number;
  requestId: string | null;
  organizationId: string | null;
  actorUserId: string | null;
}
