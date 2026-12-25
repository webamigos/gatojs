import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";

const LIBRARY_ERROR_PATH = "/sign-in";
const MAX_LOGGED_CLIENT_ID = 100;

export interface AuthorizeAnswer {
  location: string | null | undefined;
  returned: unknown;
}

function namedUrl(returned: unknown): unknown {
  return (returned as { url?: unknown } | null | undefined)?.url;
}

export function isAnswerToAFetch({ returned }: AuthorizeAnswer): boolean {
  return typeof namedUrl(returned) === "string";
}

function addressesOf({ location, returned }: AuthorizeAnswer): string[] {
  return [location, namedUrl(returned)].filter(
    (address) => typeof address === "string",
  );
}

export function leavesTheApp(answer: AuthorizeAnswer, origin: string): boolean {
  return addressesOf(answer).some(
    (address) =>
      !URL.canParse(address, origin) ||
      new URL(address, origin).origin !== origin,
  );
}

// WHY: a request with no client or address to trust gets the error page of better-auth, which is the
// sign-in page. A redirect to sign in may carry the request's own `error`, but it is always signed.
export function isLibraryError(
  answer: AuthorizeAnswer,
  origin: string,
): boolean {
  return addressesOf(answer).some((address) => {
    if (!URL.canParse(address, origin)) {
      return false;
    }
    const { origin: host, pathname, searchParams } = new URL(address, origin);
    return (
      host === origin &&
      pathname === LIBRARY_ERROR_PATH &&
      searchParams.has("error") &&
      !searchParams.has("sig")
    );
  });
}

// WHY: the library adds its code after the client's own parameters or in the fragment, so only the
// last one is its code. The address of the client may have an `error` parameter too.
function errorCodeIn(address: string): string | undefined {
  const { searchParams, hash } = new URL(address, "http://localhost");
  return [
    ...searchParams.getAll("error"),
    ...new URLSearchParams(hash.slice(1)).getAll("error"),
  ].at(-1);
}

// WHY: a form names its client in the body, and a flow resumed after a sign-in in the query. The
// library reads one of them, so a request that names two different clients counts as naming none.
function clientOf(...sources: unknown[]): string | null {
  const named = new Set(
    sources
      .map(
        (source) =>
          (source as { client_id?: unknown } | null | undefined)?.client_id,
      )
      .filter((clientId) => clientId !== undefined),
  );
  const [clientId] = named;
  return named.size === 1 && typeof clientId === "string" ? clientId : null;
}

interface AuthorizeRequest {
  query?: unknown;
  body?: unknown;
}

export function logRefusedConnection(
  { query, body }: AuthorizeRequest,
  answer: AuthorizeAnswer,
): void {
  const [errorCode] = addressesOf(answer)
    .filter((address) => URL.canParse(address, "http://localhost"))
    .flatMap((address) => errorCodeIn(address) ?? []);
  logger.warn("[MCP] A connection was refused", {
    clientId: clientOf(query, body)?.slice(0, MAX_LOGGED_CLIENT_ID) ?? null,
    errorCode,
  });
}

export async function allowedTheClient(
  userId: string | undefined,
  { query, body }: AuthorizeRequest,
): Promise<boolean> {
  const clientId = clientOf(query, body);
  if (userId === undefined || clientId === null) {
    return false;
  }
  const consent = await prisma.oauthConsent.findFirst({
    where: { userId, clientId },
    select: { id: true },
  });
  return consent !== null;
}
