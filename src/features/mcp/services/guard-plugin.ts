import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { defaultResource } from "./default-resource";
import { validateRegistration } from "./registration-rules";

const CLOSED_PATHS: ReadonlySet<string> = new Set([
  "/token",
  "/oauth2/client/rotate-keys",
  "/oauth2/client/rotate-secret",
  "/oauth2/create-client",
  "/oauth2/delete-client",
  "/oauth2/delete-consent",
  "/oauth2/end-session",
  "/oauth2/end-session/confirm",
  "/oauth2/get-client",
  "/oauth2/get-clients",
  "/oauth2/get-consent",
  "/oauth2/get-consents",
  "/oauth2/public-client",
  "/oauth2/public-client-prelogin",
  "/oauth2/update-client",
  "/oauth2/update-consent",
  "/oauth2/userinfo",
]);

const AUTHORIZE_PATH = "/oauth2/authorize";
const CONSENT_PATH = "/oauth2/consent";
const REGISTER_PATH = "/oauth2/register";
const ERROR_PAGE = "/oauth/error";

const CODE_PATHS: ReadonlySet<string> = new Set([
  AUTHORIZE_PATH,
  CONSENT_PATH,
  "/oauth2/continue",
]);

// WHY: after a sign-in the new session is only in the context, not in the request cookies.
// The empty query stops `disableCookieCache` from hiding a session authorize would accept.
function sessionOfTheFlow(ctx: Parameters<typeof getSessionFromCtx>[0]) {
  return getSessionFromCtx({ ...ctx, query: {} });
}

function isRegisteredApp(returned: unknown): boolean {
  return (
    typeof returned === "object" && returned !== null && "client_id" in returned
  );
}

export const gatoMcpGuardPlugin = (resource: string) =>
  ({
    id: "gato-mcp-guard",
    hooks: {
      before: [
        {
          matcher: ({ path, request }) =>
            request !== undefined && CLOSED_PATHS.has(path ?? ""),
          handler: createAuthMiddleware(async () => {
            throw new APIError("NOT_FOUND");
          }),
        },
        {
          matcher: ({ path }) => path === REGISTER_PATH,
          handler: createAuthMiddleware(async ({ body }) => {
            const refusal = validateRegistration(body);
            if (refusal !== null) {
              throw new APIError("BAD_REQUEST", { ...refusal });
            }
          }),
        },
        defaultResource(resource),
        {
          matcher: ({ path }) => path === "/oauth2/token",
          handler: createAuthMiddleware(async ({ body }) => {
            const { refuseEndedCredential } =
              await import("./token-request-check");
            await refuseEndedCredential(body);
          }),
        },
        {
          matcher: ({ path }) => CODE_PATHS.has(path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const session = await sessionOfTheFlow(ctx);
            if (session === null) {
              if (ctx.path === CONSENT_PATH) {
                throw new APIError("UNAUTHORIZED");
              }
              return;
            }
            if (session.session.impersonatedBy) {
              throw new APIError("FORBIDDEN", {
                code: "IMPERSONATION_BLOCKED",
                message:
                  "This action is not available while you act as another user",
              });
            }
            // WHY: the session may come from the cookie cache, where a suspension is minutes late.
            const user = (await ctx.context.internalAdapter.findUserById(
              session.user.id,
            )) as {
              banned?: boolean | null;
              banExpires?: Date | null;
            } | null;
            if (user === null) {
              throw new APIError("UNAUTHORIZED");
            }
            const stored = await ctx.context.internalAdapter.findSession(
              session.session.token,
            );
            // WHY: authorize may still pass with an ended session from the cookie cache; the token
            // endpoint refuses its code. An answer of a person needs a session that still exists.
            if (stored === null && ctx.path !== AUTHORIZE_PATH) {
              throw new APIError("UNAUTHORIZED");
            }
            const { banned = null, banExpires = null } = user;
            if (isSuspended({ banned, banExpires }, new Date())) {
              throw new APIError("FORBIDDEN", {
                code: "BANNED_USER",
                message:
                  "This account is suspended. Contact the administrator.",
              });
            }
          }),
        },
        {
          matcher: ({ path }) => path === CONSENT_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (session === null) {
              return;
            }
            const { approveConsent } = await import("./consent-guard");
            await approveConsent(ctx.body ?? {}, {
              sessionId: session.session.id,
              userId: session.user.id,
            });
          }),
        },
      ],
      after: [
        {
          matcher: ({ path }) => path === REGISTER_PATH,
          handler: createAuthMiddleware(async ({ context: { returned } }) => {
            if (!isRegisteredApp(returned)) {
              return;
            }
            const { deleteUnusedApps } = await import("./unused-apps");
            await deleteUnusedApps();
          }),
        },
        {
          matcher: ({ path }) => path === AUTHORIZE_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const {
              allowedTheClient,
              isAnswerToAFetch,
              isLibraryError,
              leavesTheApp,
              logRefusedConnection,
            } = await import("./authorize-answer");
            const answer = {
              location: ctx.context.responseHeaders?.get("location"),
              returned: ctx.context.returned,
            };
            const { origin } = new URL(resource);
            if (!isLibraryError(answer, origin)) {
              if (!leavesTheApp(answer, origin)) {
                return;
              }
              const session = await sessionOfTheFlow(ctx);
              if (await allowedTheClient(session?.user.id, ctx)) {
                return;
              }
            }
            logRefusedConnection(ctx, answer);
            if (isAnswerToAFetch(answer)) {
              return { redirect: true, url: ERROR_PAGE };
            }
            throw ctx.redirect(ERROR_PAGE);
          }),
        },
        {
          matcher: ({ path }) => path === CONSENT_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const { announceConnection } = await import("./consent-guard");
            await announceConnection(ctx.path, ctx.context.returned);
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
