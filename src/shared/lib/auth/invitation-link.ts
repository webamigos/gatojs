import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/env";
import {
  invitationLinkValueOf,
  type InvitationReference,
} from "./invitation-link-value";

export { readInvitationLinkValue } from "./invitation-link-value";

const PROOF_PURPOSE = "gato:invitation-link:v1";

interface InvitedAddress {
  id: string;
  email: string;
}

function invitationProof({ id, email }: InvitedAddress): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(
      `${PROOF_PURPOSE}:${id.toLowerCase()}:${email.trim().toLowerCase()}`,
    )
    .digest("base64url");
}

export function createInvitationLinkValue({
  id,
  email,
}: InvitedAddress): string {
  return invitationLinkValueOf({
    id: id.toLowerCase(),
    proof: invitationProof({ id, email }),
  });
}

export function isInvitationProofValid({
  id,
  email,
  proof,
}: InvitationReference & { email: string }): boolean {
  if (proof === null) {
    return false;
  }
  const given = Buffer.from(proof);
  const expected = Buffer.from(invitationProof({ id, email }));
  return given.length === expected.length && timingSafeEqual(given, expected);
}
