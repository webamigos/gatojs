import type { Prisma } from "@/generated/prisma/client";
import type { Grant } from "../contracts/grant.types";

// WHY: tokens carry whole seconds, so a token of the very second of its consent is a current one.
// createdAt, because allowing more to a connected app changes only updatedAt.
export function consentGivenBefore(
  { userId, clientId, organizationId }: Grant,
  issuedAtSeconds: number,
) {
  return {
    userId,
    clientId,
    referenceId: organizationId,
    createdAt: { lt: new Date((issuedAtSeconds + 1) * 1000) },
  } satisfies Prisma.OauthConsentWhereInput;
}
