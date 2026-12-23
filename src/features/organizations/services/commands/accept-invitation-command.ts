"use server";

// WHY: the invitee may have no active organization and better-auth owns every write, so getOrgContext() and service mode do not apply.

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import { forgetRequestAuth } from "@/shared/lib/auth/request-auth";
import { SESSION_EXPIRED } from "@/shared/lib/auth/session-gate";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import { acceptInvitationSchema } from "../../contracts/organization-invitation.schemas";

const INVALID_INVITATION = "organizations.invitation-invalid";
const SIGN_IN_REQUIRED = "organizations.sign-in-required";
const ACCEPT_FAILED = "organizations.accept-failed";

type AcceptInvitationResult = OperationResult<{ organizationId: string }>;

export async function acceptInvitationCommand(
  input: unknown,
): Promise<AcceptInvitationResult> {
  return translateActionResult(await acceptInvitation(input));
}

function acceptFailureCode(error: unknown): string {
  if (!(error instanceof APIError)) {
    return ACCEPT_FAILED;
  }
  return error.body?.code === SESSION_EXPIRED
    ? SIGN_IN_REQUIRED
    : INVALID_INVITATION;
}

async function acceptInvitation(
  input: unknown,
): Promise<AcceptInvitationResult> {
  const parsed = acceptInvitationSchema.safeParse(input);
  if (!parsed.success) {
    return failure(INVALID_INVITATION);
  }
  const { invitationId } = parsed.data;
  let auth: typeof import("@/shared/lib/auth").auth;
  let requestHeaders: Headers;
  let userId: string | undefined;
  try {
    ({ auth } = await import("@/shared/lib/auth"));
    requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    userId = session?.user?.id;
  } catch (error) {
    logger.error("[ORG] Failed to read the session for an invitation", {
      err: error,
    });
    return failure(ACCEPT_FAILED);
  }
  if (userId === undefined) {
    return failure(SIGN_IN_REQUIRED);
  }

  let organizationId: string;
  try {
    let accepted: Awaited<ReturnType<typeof auth.api.acceptInvitation>>;
    try {
      accepted = await auth.api.acceptInvitation({
        headers: requestHeaders,
        body: { invitationId },
      });
    } finally {
      forgetRequestAuth();
    }
    const acceptedOrganizationId = accepted?.invitation?.organizationId;
    if (!acceptedOrganizationId) {
      return failure(ACCEPT_FAILED);
    }
    organizationId = acceptedOrganizationId;
  } catch (error) {
    logger.warn("[ORG] Failed to accept invitation", {
      userId,
      err: error,
    });
    return failure(acceptFailureCode(error));
  }

  try {
    try {
      await auth.api.setActiveOrganization({
        headers: requestHeaders,
        body: { organizationId },
      });
    } finally {
      forgetRequestAuth();
    }
  } catch (error) {
    logger.error("[ORG] Failed to set active organization", {
      organizationId,
      userId,
      err: error,
    });
  }

  return { success: true, data: { organizationId } };
}
