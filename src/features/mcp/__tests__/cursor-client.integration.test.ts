import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { getConsentQuery } from "@/features/mcp/services/queries/connect-page-queries";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  addressFor,
  allow,
  BASIA,
  queryOf,
  signedIn,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import { toolAnswer } from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { resetTools } from "./mcp-tools-fixture";
import {
  authorizePath,
  exchangeCode,
  nextAddress,
  registeredClientId,
  storeConsent,
  storedCodes,
  type TokenAnswer,
} from "./oauth-flow-fixture";
import { openConsent } from "./page-fixture";
import { refusalLines } from "./refusal-log-fixture";
import { CURSOR_CALLBACK } from "./registration-cases-fixture";
import { serverRequest } from "./server-request-fixture";

const HTTPS_CALLBACK = "https://client.example/cb";
const LOOPBACK_CALLBACK = "http://localhost:8787/callback";
const BACK_TO_CURSOR = {
  en: "Back to the Cursor app on this computer.",
  pl: "Z powrotem do aplikacji Cursor na tym komputerze.",
};
const OWN_COMPUTER = {
  en: "This app runs on your computer. Connect only if you started it yourself.",
  pl: "Ta aplikacja działa na Twoim komputerze. Połącz ją tylko, jeśli to Ty ją uruchamiasz.",
};

let world: World;
let basia: Visitor;
let logs: LogCapture | undefined;

function registered(
  redirectUris: readonly string[],
  clientName = "Cursor",
): Promise<string> {
  return registeredClientId({
    client_name: clientName,
    redirect_uris: redirectUris,
  });
}

async function consentQuery(
  clientId: string,
  redirectUri: string,
): Promise<string> {
  const address = await addressFor(basia, clientId, redirectUri);
  expect(address.pathname).toBe("/oauth/consent");
  return queryOf(address);
}

async function consentData(
  clientId: string,
  redirectUri: string,
): Promise<unknown> {
  const query = await consentQuery(clientId, redirectUri);
  serverRequest.headers = await basia.requestHeaders();
  return getConsentQuery(query);
}

async function allowedAddress(clientId: string): Promise<string> {
  const response = await allow(
    basia,
    await consentQuery(clientId, CURSOR_CALLBACK),
    world.alfaId,
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { url: string }).url;
}

async function expectInvalidRedirect(clientId: string): Promise<void> {
  expect(refusalLines(logs)).toEqual([
    { level: "warn", attributes: { clientId, errorCode: "invalid_redirect" } },
  ]);
  expect(await storedCodes()).toBe(0);
}

function codeIn(address: string): string {
  return new URL(address).searchParams.get("code") ?? "missing";
}

beforeEach(async () => {
  resetTools();
  world = await seedWorldOfTheEndpoint();
  basia = await signedIn(BASIA);
  logs = captureLogs();
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("connecting the Cursor app", () => {
  it("ends in a token that works on the MCP endpoint", async () => {
    const clientId = await registered([CURSOR_CALLBACK]);

    const address = await allowedAddress(clientId);

    expect(address).toMatch(
      /^cursor:\/\/anysphere\.cursor-mcp\/oauth\/callback\?/,
    );
    const parameters = new URL(address).searchParams;
    expect(parameters.get("code")).toMatch(/\S/);
    expect(parameters.get("state")).toBe("state-1");
    expect(parameters.has("error")).toBe(false);

    const response = await exchangeCode(clientId, codeIn(address), {
      redirect_uri: "cursor://anysphere.cursor-mcp/oauth/callback",
    });
    expect(response.status).toBe(200);
    const { access_token: token } = (await response.json()) as TokenAnswer;
    const answer = await toolAnswer(token, "mcp_whoami");
    expect(answer.isError).not.toBe(true);
    expect(JSON.stringify(answer.structuredContent)).toContain("Alfa");
  });

  it.each([
    ["another address", { redirect_uri: HTTPS_CALLBACK }],
    [
      "another Cursor address",
      { redirect_uri: "cursor://anysphere.cursor-mcp/oauth/callback/" },
    ],
    [
      "another code verifier",
      {
        redirect_uri: CURSOR_CALLBACK,
        code_verifier: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      },
    ],
  ])("gives no token for a code sent with %s", async (_label, changed) => {
    const clientId = await registered([CURSOR_CALLBACK]);
    const code = codeIn(await allowedAddress(clientId));

    const response = await exchangeCode(clientId, code, changed);

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await response.json()).not.toHaveProperty("access_token");
  });

  it.each([
    "cursor://anysphere.cursor-mcp/oauth/callback/",
    "cursor://anysphere.cursor-mcp/oauth/callback?from=mcp",
    "cursor://anysphere.cursor-mcp/oauth/other",
    "cursor://anysphere.cursor-mcp:5555/oauth/callback",
    "cursor://evil.cursor-mcp/oauth/callback",
    "CURSOR://anysphere.cursor-mcp/oauth/callback",
    "vscode://anysphere.cursor-mcp/oauth/callback",
  ])("never sends a person who already agreed to %s", async (requested) => {
    const clientId = await registered([CURSOR_CALLBACK]);
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });

    const response = await basia.browser.get(
      authorizePath(clientId, requested),
    );

    expect((await nextAddress(response))?.href).toBe(
      "http://localhost:3000/oauth/error",
    );
    await expectInvalidRedirect(clientId);
  });

  it("sends a person who already agreed to the registered address with a code", async () => {
    const clientId = await registered([CURSOR_CALLBACK]);
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });

    const response = await basia.browser.get(
      authorizePath(clientId, CURSOR_CALLBACK),
    );

    expect(response.headers.get("location")).toMatch(
      /^cursor:\/\/anysphere\.cursor-mcp\/oauth\/callback\?code=[^&]+&state=state-1/,
    );
    expect(await storedCodes()).toBe(1);
  });

  it("is refused for a client that did not register the Cursor address", async () => {
    const clientId = await registered([HTTPS_CALLBACK]);

    const address = await addressFor(basia, clientId, CURSOR_CALLBACK);

    expect(address.href).toBe("http://localhost:3000/oauth/error");
    await expectInvalidRedirect(clientId);
  });
});

describe("the consent data of a request", () => {
  it("names the Cursor app for its address", async () => {
    const clientId = await registered([CURSOR_CALLBACK], "Bank");

    expect(await consentData(clientId, CURSOR_CALLBACK)).toEqual({
      refusal: null,
      data: expect.objectContaining({
        clientName: "Bank",
        desktopApp: "Cursor",
        runsOnThisComputer: true,
        organization: { id: world.alfaId, name: "Alfa" },
        email: "basia@example.com",
      }),
    });
  });

  it.each([
    ["https", HTTPS_CALLBACK, "client.example", false],
    ["loopback", LOOPBACK_CALLBACK, "localhost:8787", true],
  ])(
    "names the host and no app for a client on %s that calls itself Cursor",
    async (_label, redirectUri, redirectHost, runsOnThisComputer) => {
      const clientId = await registered([redirectUri]);

      expect(await consentData(clientId, redirectUri)).toEqual({
        refusal: null,
        data: {
          clientName: "Cursor",
          desktopApp: null,
          redirectHost,
          runsOnThisComputer,
          organization: { id: world.alfaId, name: "Alfa" },
          email: "basia@example.com",
        },
      });
    },
  );

  it.each([
    ["Cursor", CURSOR_CALLBACK, { desktopApp: "Cursor" }],
    [
      "https",
      HTTPS_CALLBACK,
      { desktopApp: null, redirectHost: "client.example" },
    ],
    [
      "loopback",
      LOOPBACK_CALLBACK,
      { desktopApp: null, redirectHost: "localhost:8787" },
    ],
  ])(
    "follows the requested %s address of a client with three, one of them public",
    async (_label, redirectUri, destination) => {
      const clientId = await registered([
        HTTPS_CALLBACK,
        CURSOR_CALLBACK,
        LOOPBACK_CALLBACK,
      ]);

      expect(await consentData(clientId, redirectUri)).toEqual({
        refusal: null,
        data: expect.objectContaining({
          ...destination,
          runsOnThisComputer: false,
        }),
      });
    },
  );

  it.each([
    ["Cursor", CURSOR_CALLBACK, "Cursor"],
    ["loopback", LOOPBACK_CALLBACK, null],
  ])(
    "says that a client with the Cursor and a loopback address runs on this computer, on the %s request",
    async (_label, redirectUri, desktopApp) => {
      const clientId = await registered([LOOPBACK_CALLBACK, CURSOR_CALLBACK]);

      expect(await consentData(clientId, redirectUri)).toEqual({
        refusal: null,
        data: expect.objectContaining({ desktopApp, runsOnThisComputer: true }),
      });
    },
  );

  it("names no app for another cursor address that is already stored", async () => {
    const stored = "cursor://evil.cursor-mcp/oauth/callback";
    const clientId = await registered([HTTPS_CALLBACK]);
    await prisma.oauthClient.update({
      where: { clientId },
      data: { redirectUris: [stored], applicationType: "native" },
    });

    expect(await consentData(clientId, stored)).toEqual({
      refusal: null,
      data: expect.objectContaining({
        desktopApp: null,
        redirectHost: "evil.cursor-mcp",
      }),
    });
  });
});

describe("the consent page of the Cursor app", () => {
  it.each(["en", "pl"] as const)(
    "says in %s where a person goes, with our name of the app and not the one of the client",
    async (locale) => {
      const clientId = await registered([CURSOR_CALLBACK], "Bank");

      const page = await openConsent(
        basia,
        await consentQuery(clientId, CURSOR_CALLBACK),
        locale,
      );

      expect(page.text).toContain(BACK_TO_CURSOR[locale]);
      expect(page.text).toContain(OWN_COMPUTER[locale]);
      expect(page.text).toContain("Bank");
      expect(page.html).not.toContain("anysphere.cursor-mcp");
      expect(page.buttons).toHaveLength(2);
    },
  );

  it("shows the host when the same client asks with its https address", async () => {
    const clientId = await registered([CURSOR_CALLBACK, HTTPS_CALLBACK]);

    const page = await openConsent(
      basia,
      await consentQuery(clientId, HTTPS_CALLBACK),
    );

    expect(page.text).toContain("Back to the app at client.example.");
    expect(page.text).not.toContain(BACK_TO_CURSOR.en);
    expect(page.text).not.toContain(OWN_COMPUTER.en);
  });
});
