import { readBodyString } from "@/features/auth/services/signup-gate";
import {
  assertSignupAllowed,
  chooseInvitation,
  classifyCreationPath,
  signupDisabledError,
  type PendingInvitation,
} from "@/features/auth/services/signup-policy";
import {
  invalidInvitation,
  resolveSignupMembership,
  type SignupMembership,
} from "@/features/organizations/services/signup-membership";
import { sameEmail } from "@/shared/lib/email-filter";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { isInvitationProofValid } from "./invitation-link";
import {
  readInvitationLinkValue,
  type InvitationReference,
} from "./invitation-link-value";
import { isInviteSignup } from "./invite-signup-scope";
import { MAGIC_LINK_VERIFY_PATH } from "./magic-link-paths";

export const EMAIL_SIGNUP_PATH = "/sign-up/email";

export interface SignupAdmissionInput {
  path: string | undefined;
  user: { email: string; emailVerified: boolean };
  body: unknown;
  oauthServerContext: unknown;
  magicLinkInvitationId?: string | null;
  publicSignup: boolean;
}

export interface SignupDecisionInput extends SignupAdmissionInput {
  user: { email: string; name: string; emailVerified: boolean };
  multiOrg: boolean;
}

export type SignupAdmission =
  { kind: "exempt" } | { kind: "admitted"; invitationId: string | null };

export type SignupDecision =
  { kind: "exempt" } | { kind: "proceed"; membership: SignupMembership };

function invitationHint(input: SignupAdmissionInput): string | null {
  if (input.path === EMAIL_SIGNUP_PATH) {
    return readBodyString(input.body, "invitationId") ?? null;
  }
  if (input.path === MAGIC_LINK_VERIFY_PATH) {
    return input.magicLinkInvitationId ?? null;
  }
  return readBodyString(input.oauthServerContext, "invitationId") ?? null;
}

function countsForAddress(
  { id, proof }: InvitationReference,
  user: SignupAdmissionInput["user"],
): boolean {
  return (
    user.emailVerified ||
    isInviteSignup() ||
    isInvitationProofValid({ id, email: user.email, proof })
  );
}

function hintedInvitationId(
  hint: string | null,
  user: SignupAdmissionInput["user"],
): string | null {
  const invitation = readInvitationLinkValue(hint);
  return invitation !== null && countsForAddress(invitation, user)
    ? invitation.id
    : null;
}

function pendingInvitations(email: string): Promise<PendingInvitation[]> {
  return withoutTenantScope("sign-up: pending invitations of an email", () =>
    prisma.invitation.findMany({
      where: {
        email: sameEmail(email),
        status: "pending",
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "asc" },
    }),
  );
}

function localPart(email: string): string {
  return email.split("@")[0] ?? email;
}

export async function admitSignup(
  input: SignupAdmissionInput,
): Promise<SignupAdmission> {
  const kind = classifyCreationPath(input.path);
  if (kind === "unknown") {
    throw signupDisabledError();
  }
  if (kind === "admin-created") {
    return { kind: "exempt" };
  }
  const { user } = input;
  const hint = invitationHint(input);
  const hintedId = hintedInvitationId(hint, user);
  const skipLookup =
    input.publicSignup && !user.emailVerified && hintedId === null;
  const candidates = skipLookup ? [] : await pendingInvitations(user.email);
  const chosen = chooseInvitation({
    emailVerified: user.emailVerified,
    hintedInvitationId: hintedId,
    candidates,
  });
  if (
    input.path === EMAIL_SIGNUP_PATH &&
    hint !== null &&
    chosen?.id !== hintedId
  ) {
    throw invalidInvitation();
  }
  assertSignupAllowed({
    publicSignup: input.publicSignup,
    hasInvitation: chosen !== null,
  });
  return { kind: "admitted", invitationId: chosen?.id ?? null };
}

export async function decideSignup(
  input: SignupDecisionInput,
): Promise<SignupDecision> {
  const admission = await admitSignup(input);
  if (admission.kind === "exempt") {
    return admission;
  }
  const { user } = input;
  const membership = await resolveSignupMembership({
    multiOrg: input.multiOrg,
    invitationId: admission.invitationId,
    userName: user.name || localPart(user.email),
    email: user.email,
  });
  return { kind: "proceed", membership };
}
