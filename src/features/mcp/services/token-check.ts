import { requireMcpAuth } from "@better-auth/mcp";
import { createResourceServerChallenge } from "@better-auth/oauth-provider";
import { APIError } from "better-auth/api";
import { auth } from "@/shared/lib/auth";
import { errorAnswer } from "./endpoint-answers";
import { appOrigin } from "./endpoint-settings";
import { mcpResourceOf } from "./mcp-origin";
import { verificationRequest } from "./verification-request";

const REQUIRED_SCOPES = ["mcp:read"];
const CAUSE = /, error_description="[^"]*"/;

export type TokenCheck =
  { claims: object; refusal: null } | { claims: null; refusal: Response };

// WHY: the text of the library says why a token failed, for example that it expired. A caller
// learns only that it is not valid.
function refusalOf({ status, headers }: Response): Response {
  const challenge = headers.get("www-authenticate") ?? "";
  return errorAnswer(
    status,
    status === 403 ? "insufficient_scope" : "unauthorized",
    { "WWW-Authenticate": challenge.replace(CAUSE, "") },
  );
}

function namesNoSingleKey(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "ERR_JWKS_MULTIPLE_MATCHING_KEYS"
  );
}

// WHY: with two signing keys the library reports a token without a key id as its own failure.
// The caller chose that token, so it gets the answer of every other bad token.
function badTokenAnswer(request: Request, resource: string): Response {
  const challenge = createResourceServerChallenge(
    new APIError("UNAUTHORIZED", { error: "invalid_token" }),
    resource,
    { challengeScopes: REQUIRED_SCOPES, request },
  );
  return new Response(null, { status: 401, headers: challenge?.headers });
}

export async function checkToken(request: Request): Promise<TokenCheck> {
  const resource = mcpResourceOf(appOrigin());
  let verified: object | null = null;
  const check = requireMcpAuth(
    auth,
    async (_request, claims) => {
      verified = claims;
      return new Response(null);
    },
    { resource, requiredScopes: REQUIRED_SCOPES },
  );
  const presented = verificationRequest(request, resource);
  const answer = await check(presented).catch((error: unknown) => {
    if (namesNoSingleKey(error)) {
      return badTokenAnswer(presented, resource);
    }
    throw error;
  });
  return verified === null
    ? { claims: null, refusal: refusalOf(answer) }
    : { claims: verified, refusal: null };
}
