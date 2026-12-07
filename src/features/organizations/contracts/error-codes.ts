export const ORGANIZATIONS_ERROR_CODES = [
  "organizations.invitation-invalid",
  "organizations.sign-in-required",
  "organizations.accept-failed",
  "organizations.no-access",
  "organizations.timezone-failed",
  "organizations.timezone-denied",
  "organizations.timezone-invalid",
] as const;

export type OrganizationsErrorCode = (typeof ORGANIZATIONS_ERROR_CODES)[number];
