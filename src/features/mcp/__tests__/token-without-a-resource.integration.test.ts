import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  allow,
  BASIA,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  authorizePath,
  codeOf,
  CODE_VERIFIER,
  nextAddress,
  REDIRECT_URI,
  registeredClientId,
  rowsOf,
  storeConsent,
  token,
  type TokenAnswer,
} from "./oauth-flow-fixture";

let world: World;
let clientId: string;
let basia: Visitor;

function pathWithout(...names: string[]): string {
  const [path = "", query = ""] = authorizePath(clientId).split("?");
  const parameters = new URLSearchParams(query);
  names.forEach((name) => parameters.delete(name));
  return `${path}?${parameters.toString()}`;
}

function exchange(code: string | null): Promise<Response> {
  return token({
    grant_type: "authorization_code",
    client_id: clientId,
    code: code ?? "missing",
    code_verifier: CODE_VERIFIER,
    redirect_uri: REDIRECT_URI,
  });
}

async function expectTokenOfTheEndpoint(
  response: Response,
): Promise<TokenAnswer> {
  expect(response.status).toBe(200);
  const answer = (await response.json()) as TokenAnswer;
  expect(answer.expires_in).toBe(900);
  const claims = JSON.parse(
    Buffer.from(answer.access_token.split(".")[1] ?? "", "base64url").toString(
      "utf8",
    ) || "{}",
  ) as Record<string, unknown>;
  expect(claims).toMatchObject({
    aud: "http://localhost:3000/api/mcp",
    sub: world.basiaId,
    azp: clientId,
    org_id: world.alfaId,
  });
  expect(await rowsOf("oauthAccessToken")).toEqual([]);
  return answer;
}

beforeEach(async () => {
  world = await seedWorld();
  clientId = await registeredClientId();
  basia = await signedIn(BASIA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a client that never names the resource", () => {
  beforeEach(() =>
    storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    }),
  );

  it("gets a token for this endpoint and its organization", async () => {
    const code = await codeOf(await basia.browser.get(pathWithout("resource")));

    await expectTokenOfTheEndpoint(await exchange(code));
  });

  it("gets the same kind of token from a refresh", async () => {
    const code = await codeOf(await basia.browser.get(pathWithout("resource")));
    const { refresh_token: refreshToken } = await expectTokenOfTheEndpoint(
      await exchange(code),
    );

    await expectTokenOfTheEndpoint(
      await token({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: refreshToken,
      }),
    );
  });

  it("gets the same kind of token after an authorization sent as a form", async () => {
    const { headers } = await basia
      .requestHeaders()
      .then((sent) => ({ headers: sent }));
    headers.set("content-type", "application/x-www-form-urlencoded");
    headers.set("origin", "http://localhost:3000");
    const [path = "", query = ""] = pathWithout("resource").split("?");
    const response = await auth.handler(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: "POST",
        headers,
        body: query,
      }),
    );

    await expectTokenOfTheEndpoint(await exchange(await codeOf(response)));
  });

  it("gets no token after the user left the organization", async () => {
    const code = await codeOf(await basia.browser.get(pathWithout("resource")));
    await removeMember(world.alfaId, world.basiaId);

    const response = await exchange(code);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
    expect(await rowsOf("oauthAccessToken")).toEqual([]);
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it("still gets no token for a resource that is not this endpoint", async () => {
    const address = await nextAddress(
      await basia.browser.get(
        `${pathWithout("resource")}&resource=${encodeURIComponent("https://other.example/api/mcp")}`,
      ),
    );

    expect(address?.searchParams.get("error")).toBe("invalid_target");
    expect(address?.searchParams.has("code")).toBe(false);
  });
});

describe("a first connection that never names the resource", () => {
  it("stores the resource with the consent", async () => {
    const address = await nextAddress(
      await basia.browser.get(pathWithout("resource")),
    );
    expect(address?.pathname).toBe("/oauth/consent");

    const response = await allow(
      basia,
      queryOf(address ?? new URL("http://localhost:3000")),
      world.alfaId,
    );

    expect(await rowsOf("oauthConsent")).toEqual([
      expect.objectContaining({
        clientId,
        userId: world.basiaId,
        referenceId: world.alfaId,
        resources: ["http://localhost:3000/api/mcp"],
      }),
    ]);
    await expectTokenOfTheEndpoint(await exchange(await codeOf(response)));
  });
});
