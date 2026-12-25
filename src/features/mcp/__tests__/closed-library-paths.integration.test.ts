import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  BASIA,
  seedWorld,
  signedIn,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  registeredClientId,
  rowsOf,
  sendForm,
  storeConsent,
} from "./oauth-flow-fixture";

let world: World;
let clientId: string;
let consentId: string;
let basia: Visitor;

beforeEach(async () => {
  world = await seedWorld();
  clientId = await registeredClientId();
  const { adapter } = await auth.$context;
  await adapter.update({
    model: "oauthClient",
    where: [{ field: "clientId", value: clientId }],
    update: { userId: world.basiaId },
  });
  await storeConsent({
    clientId,
    userId: world.basiaId,
    organizationId: world.alfaId,
  });
  const [consent] = await rowsOf("oauthConsent");
  consentId = String(consent?.id);
  basia = await signedIn(BASIA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a signed-in person who owns the client and the consent", () => {
  it.each([
    ["/token", () => "/token"],
    ["/oauth2/get-client", () => `/oauth2/get-client?client_id=${clientId}`],
    ["/oauth2/get-clients", () => "/oauth2/get-clients"],
    [
      "/oauth2/public-client",
      () => `/oauth2/public-client?client_id=${clientId}`,
    ],
    ["/oauth2/get-consent", () => `/oauth2/get-consent?id=${consentId}`],
    ["/oauth2/get-consents", () => "/oauth2/get-consents"],
    ["/oauth2/userinfo", () => "/oauth2/userinfo"],
    ["/oauth2/end-session", () => "/oauth2/end-session"],
  ])("gets 404 and nothing else from GET %s", async (_path, address) => {
    const response = await basia.browser.get(address());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  it.each([
    [
      "/oauth2/create-client",
      () => ({ redirect_uris: ["https://client.example/cb"] }),
    ],
    [
      "/oauth2/update-client",
      () => ({ client_id: clientId, update: { client_name: "Other" } }),
    ],
    ["/oauth2/delete-client", () => ({ client_id: clientId })],
    ["/oauth2/client/rotate-secret", () => ({ client_id: clientId })],
    [
      "/oauth2/client/rotate-keys",
      () => ({
        client_assertion: "a",
        client_assertion_type: "b",
        jwks: { keys: [{ kty: "OKP" }] },
      }),
    ],
    [
      "/oauth2/public-client-prelogin",
      () => ({ client_id: clientId, oauth_query: "" }),
    ],
    [
      "/oauth2/update-consent",
      () => ({ id: consentId, update: { scopes: ["mcp:read"] } }),
    ],
    ["/oauth2/delete-consent", () => ({ id: consentId })],
  ])("gets 404 from POST %s and changes nothing", async (path, body) => {
    const before = [await rowsOf("oauthClient"), await rowsOf("oauthConsent")];

    const response = await basia.browser.post(path, body());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect([await rowsOf("oauthClient"), await rowsOf("oauthConsent")]).toEqual(
      before,
    );
  });

  it.each([
    ["/oauth2/end-session", () => ({ client_id: clientId })],
    ["/oauth2/end-session/confirm", () => ({ action: "confirm" })],
  ])("gets 404 for a form sent to %s", async (path, form) => {
    const response = await sendForm(path, form());

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });
});

describe("the code of the app on the server", () => {
  it("may still read a client through the library", async () => {
    const client = await auth.api.getOAuthClientPublic({
      query: { client_id: clientId },
      headers: await basia.requestHeaders(),
    });

    expect(client).toMatchObject({
      client_id: clientId,
      client_name: "Claude",
    });
  });
});
