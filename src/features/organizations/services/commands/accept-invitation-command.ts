"use server";

// WHY: the invitee may have no active organization and better-auth owns every write, so getOrgContext() and service mode do not apply.

import { headers } from "next/headers";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { acceptInvitationSchema } from "../../contracts/organization-invitation.schemas";

const INVALID_INVITATION = "Nieprawidłowe zaproszenie";
const SIGN_IN_REQUIRED = "Zaloguj się, aby przyjąć zaproszenie";
const ACCEPT_FAILED = "Nie udało się przyjąć zaproszenia";

export async function acceptInvitationCommand(
  input: unknown,
): Promise<OperationResult<{ organizationId: string }>> {
  const parsed = acceptInvitationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: INVALID_INVITATION };
  }
  const { invitationId } = parsed.data;
  let auth: typeof import("@/shared/lib/auth").auth;
  let requestHeaders: Headers;
  let signedIn: boolean;
  try {
    ({ auth } = await import("@/shared/lib/auth"));
    requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    signedIn = Boolean(session?.user);
  } catch (error) {
    logger.error("[ORG] Failed to read the session for an invitation", {
      err: error,
    });
    return { success: false, error: ACCEPT_FAILED };
  }
  if (!signedIn) {
    return { success: false, error: SIGN_IN_REQUIRED };
  }

  let organizationId: string;
  try {
    const accepted = await auth.api.acceptInvitation({
      headers: requestHeaders,
      body: { invitationId },
    });
    const acceptedOrganizationId = accepted?.invitation?.organizationId;
    if (!acceptedOrganizationId) {
      return { success: false, error: ACCEPT_FAILED };
    }
    organizationId = acceptedOrganizationId;
  } catch (error) {
    logger.warn("[ORG] Failed to accept invitation", {
      invitationId,
      err: error,
    });
    return { success: false, error: ACCEPT_FAILED };
  }

  try {
    await auth.api.setActiveOrganization({
      headers: requestHeaders,
      body: { organizationId },
    });
  } catch (error) {
    logger.error("[ORG] Failed to set active organization", {
      organizationId,
      err: error,
    });
  }

  return { success: true, data: { organizationId } };
}
