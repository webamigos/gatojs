import { mcp } from "@better-auth/mcp";
import { jwt } from "better-auth/plugins";
import { gatoMcpGuardPlugin } from "./services/guard-plugin";
import { mcpOriginOf, mcpResourceOf } from "./services/mcp-origin";

const SCOPES = ["mcp:read", "offline_access"];
const ACCESS_TOKEN_SECONDS = 900;

// WHY: `@/env` imports this file, so code that needs the database is loaded on the first request.
function authorizationServer(resource: string) {
  return mcp({
    loginPage: "/sign-in",
    consentPage: "/oauth/consent",
    resource,
    scopes: SCOPES,
    grantTypes: ["authorization_code", "refresh_token"],
    resources: [
      {
        identifier: resource,
        allowedScopes: SCOPES,
        accessTokenTtl: ACCESS_TOKEN_SECONDS,
      },
    ],
    resourceSeedMode: "merge",
    refreshTokenReuseInterval: 0,
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultApplicationType: "infer",
    postLogin: {
      page: "/oauth/organization",
      shouldRedirect: async (signedIn) =>
        (await import("./services/post-login")).needsOrganizationPicker(
          signedIn,
        ),
      consentReferenceId: async (signedIn) =>
        (await import("./services/post-login")).consentReference(signedIn),
    },
    customAccessTokenClaims: async (token) =>
      (await import("./services/token-claims")).organizationClaims(token),
    rateLimit: {
      token: { window: 60, max: 120 },
      register: { window: 60, max: 30 },
    },
  });
}

// WHY: `@/env` imports this file through the module registry, so APP_URL comes from the process.
// An address env.ts refuses gives no plugins here: the start then fails with an error naming APP_URL.
const origin = mcpOriginOf(process.env.APP_URL);

export const authPlugins =
  origin === null
    ? []
    : [
        jwt({ disableSettingJwtHeader: true }),
        authorizationServer(mcpResourceOf(origin)),
        gatoMcpGuardPlugin(mcpResourceOf(origin)),
      ];
