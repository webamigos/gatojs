import { invalidInvitation } from "@/features/organizations/services/signup-membership";
import { isInvitationProofValid } from "./invitation-link";
import {
  readInvitationLinkValue,
  type InvitationReference,
} from "./invitation-link-value";

type InvitationIdField =
  { source: "body"; field: "invitationId" } | { source: "query"; field: "id" };

type BareIdContext = {
  body?: { invitationId: string };
  query?: { id: string };
};

export interface InvitationRequest {
  invitation: InvitationReference;
  bareIdContext: BareIdContext;
}

const INVITEE_PATHS: ReadonlyMap<string, InvitationIdField> = new Map([
  [
    "/organization/accept-invitation",
    { source: "body", field: "invitationId" },
  ],
  [
    "/organization/reject-invitation",
    { source: "body", field: "invitationId" },
  ],
  ["/organization/get-invitation", { source: "query", field: "id" }],
]);

function fieldOf(source: unknown, field: string): unknown {
  return typeof source === "object" && source !== null
    ? (source as Record<string, unknown>)[field]
    : undefined;
}

export function readInvitationRequest(ctx: {
  path: string;
  body: unknown;
  query: unknown;
}): InvitationRequest | null {
  const location = INVITEE_PATHS.get(ctx.path);
  if (location === undefined) {
    return null;
  }
  const invitation = readInvitationLinkValue(
    fieldOf(ctx[location.source], location.field),
  );
  if (invitation === null) {
    return null;
  }
  return {
    invitation,
    bareIdContext: {
      [location.source]: { [location.field]: invitation.id },
    },
  };
}

export function assertInvitationAddressConfirmed(
  { id, proof }: InvitationReference,
  user: { email: string; emailVerified: boolean },
): void {
  if (
    !user.emailVerified &&
    !isInvitationProofValid({ id, email: user.email, proof })
  ) {
    throw invalidInvitation();
  }
}
