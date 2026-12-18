import { APIError } from "better-auth/api";

interface SignupPolicyInput {
  publicSignup: boolean;
  hasInvitation: boolean;
}

export type CreationPathKind = "admin-created" | "self-service" | "unknown";

export type PendingInvitation = {
  id: string;
  organizationId: string;
  role: string;
  createdAt: Date;
};

export const SELF_SERVICE_CREATION_PATHS: readonly string[] = [
  "/sign-up/email",
  "/sign-in/social",
  "/callback/:id",
  "/magic-link/verify",
  "/sign-in/email-otp",
];

export const ADMIN_CREATION_PATHS: readonly string[] = ["/admin/create-user"];

export function signupDisabledError(): APIError {
  return new APIError("FORBIDDEN", {
    code: "SIGNUP_DISABLED",
    message: "Sign-up is disabled",
  });
}

export function assertSignupAllowed({
  publicSignup,
  hasInvitation,
}: SignupPolicyInput): void {
  if (!publicSignup && !hasInvitation) {
    throw signupDisabledError();
  }
}

function segmentMatches(pattern: string, segment: string | undefined): boolean {
  return pattern === segment || (pattern.startsWith(":") && Boolean(segment));
}

export function pathMatches(pattern: string, path: string): boolean {
  const patternSegments = pattern.split("/");
  const pathSegments = path.split("/");
  return (
    patternSegments.length === pathSegments.length &&
    patternSegments.every((segment, index) =>
      segmentMatches(segment, pathSegments[index]),
    )
  );
}

function matchesAny(patterns: readonly string[], path: string): boolean {
  return patterns.some((pattern) => pathMatches(pattern, path));
}

export function classifyCreationPath(
  path: string | undefined,
): CreationPathKind {
  if (path === undefined) {
    return "unknown";
  }
  if (matchesAny(ADMIN_CREATION_PATHS, path)) {
    return "admin-created";
  }
  return matchesAny(SELF_SERVICE_CREATION_PATHS, path)
    ? "self-service"
    : "unknown";
}

function byAgeThenId(
  first: PendingInvitation,
  second: PendingInvitation,
): number {
  return (
    first.createdAt.getTime() - second.createdAt.getTime() ||
    first.id.localeCompare(second.id)
  );
}

export function chooseInvitation<Candidate extends PendingInvitation>(input: {
  emailVerified: boolean;
  hintedInvitationId: string | null;
  candidates: readonly Candidate[];
}): Candidate | null {
  const hinted = input.candidates.find(
    (candidate) => candidate.id === input.hintedInvitationId,
  );
  if (hinted) {
    return hinted;
  }
  if (!input.emailVerified) {
    return null;
  }
  return [...input.candidates].sort(byAgeThenId)[0] ?? null;
}
