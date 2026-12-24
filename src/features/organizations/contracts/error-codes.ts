export const ORGANIZATIONS_ERROR_CODES = [
  "organizations.invitation-invalid",
  "organizations.sign-in-required",
  "organizations.accept-failed",
  "organizations.no-access",
  "organizations.timezone-failed",
  "organizations.timezone-denied",
  "organizations.timezone-invalid",
  "organizations.invitation-resend-failed",
  "organizations.invitation-not-pending",
  "organizations.invitation-already-member",
  "organizations.invitation-other-active",
  "organizations.invitation-resend-limit",
] as const;

export type OrganizationsErrorCode = (typeof ORGANIZATIONS_ERROR_CODES)[number];
