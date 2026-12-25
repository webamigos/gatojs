import type { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";
import type { Connection } from "../contracts/connect.types";
import { signedOAuthRequest, type OAuthRequest } from "./oauth-request";

type StoredSession = Awaited<ReturnType<typeof readAuthoritativeSession>>;

export type OpenedConnection =
  | { refusal: "signed-out" | "impersonating" | "expired" }
  | {
      refusal: null;
      connection: Connection;
      request: OAuthRequest;
      email: string;
    };

export async function openConnection(
  stored: StoredSession,
  oauthQuery: string,
): Promise<OpenedConnection> {
  if (stored?.session.impersonatedBy) {
    return { refusal: "impersonating" };
  }
  // WHY: the auth setup reads the environment when it loads, and next build loads the pages without one.
  const { auth } = await import("@/shared/lib/auth");
  const { secret } = await auth.$context;
  const request = await signedOAuthRequest(oauthQuery, secret);
  if (request === null) {
    return { refusal: "expired" };
  }
  if (!stored) {
    return { refusal: "signed-out" };
  }
  const { session, user } = stored;
  return {
    refusal: null,
    connection: {
      sessionId: session.id,
      userId: user.id,
      clientId: request.clientId,
    },
    request,
    email: user.email,
  };
}
