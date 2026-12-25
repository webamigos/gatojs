import { APIError } from "better-auth/api";
import { emitLogged } from "@/shared/lib/auth/events-plugin";
import { clientNameOf } from "./client-name";
import { mayConnect } from "./connect-eligibility";
import { pickedOrganization } from "./connect-organization";
import { findSelection } from "./connect-selection";
import { consentApproval, type ConsentApproval } from "./consent-approval";
import { currentOAuthRequest } from "./oauth-request";

export interface ConsentAnswer {
  accept?: unknown;
  organization_id?: unknown;
  scope?: unknown;
}

const REFUSED = {
  code: "MCP_CONNECT_REFUSED",
  message: "You cannot connect AI apps in this organization",
};
const EXPIRED = {
  code: "MCP_CONNECT_EXPIRED",
  message: "The chosen organization expired, start the connection again",
};

async function approvalOf(
  answer: ConsentAnswer,
  { sessionId, userId }: { sessionId: string; userId: string },
): Promise<ConsentApproval | null> {
  const request = await currentOAuthRequest();
  if (request === null || request.clearedSessionId !== sessionId) {
    return null;
  }
  const { clientId } = request;
  const connection = { sessionId, userId, clientId };
  const picked = await pickedOrganization(connection);
  if (picked === null && (await findSelection(connection))?.expired) {
    throw new APIError("FORBIDDEN", EXPIRED);
  }
  if (
    picked === null ||
    picked.id !== answer.organization_id ||
    !(await mayConnect(userId, picked.id))
  ) {
    return null;
  }
  const scopes =
    typeof answer.scope === "string" ? answer.scope.split(" ") : request.scopes;
  return { userId, clientId, organizationId: picked.id, scopes };
}

export async function approveConsent(
  answer: ConsentAnswer,
  signedIn: { sessionId: string; userId: string },
): Promise<void> {
  if (answer.accept !== true) {
    return;
  }
  const approval = await approvalOf(answer, signedIn);
  if (approval === null) {
    throw new APIError("FORBIDDEN", REFUSED);
  }
  await consentApproval.set(approval);
}

function carriesCode(returned: unknown): boolean {
  const url = (returned as { url?: unknown } | null | undefined)?.url;
  return (
    typeof url === "string" &&
    URL.canParse(url) &&
    new URL(url).searchParams.has("code")
  );
}

export async function announceConnection(
  path: string,
  returned: unknown,
): Promise<void> {
  const approval = await consentApproval.get();
  if (approval === null || !carriesCode(returned)) {
    return;
  }
  const { userId, clientId, organizationId, scopes } = approval;
  await emitLogged(path, {
    origin: { organizationId, actorUserId: userId },
    name: "mcp.connected",
    payload: {
      userId,
      clientId,
      clientName: await clientNameOf(clientId),
      scopes,
    },
  });
}
