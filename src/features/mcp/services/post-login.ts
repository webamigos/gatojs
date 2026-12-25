import { randomUUID } from "node:crypto";
import type { ConnectOrganization } from "../contracts/connect.types";
import { mayConnect } from "./connect-eligibility";
import { organizationsOf, pickedOrganization } from "./connect-organization";
import { consentApproval } from "./consent-approval";
import { currentOAuthRequest } from "./oauth-request";

interface SignedIn {
  user: { id: string };
  session: { id: string };
}

async function pickedInThisFlow({
  user,
  session,
}: SignedIn): Promise<ConnectOrganization | null> {
  const request = await currentOAuthRequest();
  return (
    request &&
    pickedOrganization({
      sessionId: session.id,
      userId: user.id,
      clientId: request.clientId,
    })
  );
}

export async function needsOrganizationPicker(
  signedIn: SignedIn & { isContinuation: boolean },
): Promise<boolean> {
  if (!signedIn.isContinuation) {
    const organizations = await organizationsOf(signedIn.user.id);
    if (organizations.length !== 1) {
      return true;
    }
  }
  return (await pickedInThisFlow(signedIn)) === null;
}

// WHY: the library offers no way to refuse here. An empty value would match a consent without an
// organization, and a constant would match a consent stored for an earlier refusal.
function matchesNoConsent(): string {
  return `refused:${randomUUID()}`;
}

export async function consentReference(signedIn: SignedIn): Promise<string> {
  const approval = await consentApproval.get();
  const organizationId =
    approval?.organizationId ?? (await pickedInThisFlow(signedIn))?.id;
  const allowed =
    organizationId !== undefined &&
    (await mayConnect(signedIn.user.id, organizationId));
  return allowed ? organizationId : matchesNoConsent();
}
