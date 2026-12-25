import { runWithRequestState } from "@better-auth/core/context";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("@/i18n/routing", async () => {
  const { nextRouting } = await import("./routing-fixture");
  return nextRouting;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

import { moduleSubscribers } from "@/server-registry.generated";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { consentApproval } from "../services/consent-approval";
import { announceConnection } from "../services/consent-guard";
import { consentReference } from "../services/post-login";
import { getOrganizationPickerQuery } from "../services/queries/connect-page-queries";
import { organizationClaims } from "../services/token-claims";
import {
  addressFor,
  allow,
  ANNA,
  BASIA,
  continued,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  storedSelections,
  storeSelection,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  registeredClientId,
  rowsOf,
  signedQueryFor,
  storedCodes,
} from "./oauth-flow-fixture";
import { openConsent } from "./page-fixture";
import { refusalLines } from "./refusal-log-fixture";
import { chooseWith, serverRequest } from "./server-request-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const EXPIRED =
  "This link has expired or is not valid. Start again from your AI app.";
const REFUSED_REFERENCE =
  /^refused:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const seenEvents: unknown[] = [];

let world: World;
let clientId: string;
let anna: Visitor;
let basia: Visitor;
let logs: LogCapture | undefined;

async function consentQueryOf(visitor: Visitor): Promise<string> {
  const oauthQuery = queryOf(await addressFor(visitor, clientId));
  await chooseWith(visitor, { oauthQuery, organizationId: world.alfaId });
  const address = await continued(visitor, oauthQuery);
  expect(address.pathname).toBe("/oauth/consent");
  return queryOf(address);
}

async function changeClient(update: Record<string, unknown>): Promise<void> {
  const { adapter } = await auth.$context;
  await adapter.update({
    model: "oauthClient",
    where: [{ field: "clientId", value: clientId }],
    update,
  });
}

async function expectExpiredPage(
  visitor: Visitor,
  oauthQuery: string,
): Promise<void> {
  const page = await openConsent(visitor, oauthQuery);

  expect(page.text).toContain(EXPIRED);
  expect(page.buttons).toEqual([]);
  expect(page.html).not.toMatch(/Claude|Alfa/);
}

async function expectNothingStored(): Promise<void> {
  expect(await rowsOf("oauthConsent")).toEqual([]);
  expect(await storedCodes()).toBe(0);
  expect(seenEvents).toEqual([]);
}

beforeAll(() => {
  (moduleSubscribers as unknown[]).push({
    module: "fixture",
    value: {
      "mcp.connected": {
        id: "fixture.connected",
        run: (event: unknown) => {
          seenEvents.push(event);
        },
      },
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  seenEvents.length = 0;
  world = await seedWorld();
  clientId = await registeredClientId();
  anna = await signedIn(ANNA);
  basia = await signedIn(BASIA);
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a consent link of another session of the same person", () => {
  it("cannot be allowed, although both sessions chose the organization", async () => {
    const otherBrowser = await signedIn(ANNA);
    await consentQueryOf(otherBrowser);
    const oauthQuery = await consentQueryOf(anna);

    const response = await allow(otherBrowser, oauthQuery, world.alfaId);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "MCP_CONNECT_REFUSED",
      message: "You cannot connect AI apps in this organization",
    });
    await expectNothingStored();
  });

  it("opens no consent page", async () => {
    const otherBrowser = await signedIn(ANNA);
    await consentQueryOf(otherBrowser);
    const oauthQuery = await consentQueryOf(anna);

    await expectExpiredPage(otherBrowser, oauthQuery);
    expect((await openConsent(anna, oauthQuery)).buttons).toHaveLength(2);
  });
});

describe("the consent page", () => {
  it("does not open for a client that was disabled", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    expect((await openConsent(basia, oauthQuery)).buttons).toHaveLength(2);
    await changeClient({ disabled: true });

    await expectExpiredPage(basia, oauthQuery);
  });

  it("does not open when the person left the chosen organization", async () => {
    const oauthQuery = await consentQueryOf(anna);
    await removeMember(world.alfaId, world.annaId);

    await expectExpiredPage(anna, oauthQuery);
  });
});

describe("Allow", () => {
  it("without the signed link is refused", async () => {
    const response = await basia.browser.post("/oauth2/consent", {
      accept: true,
      organization_id: world.alfaId,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "MCP_CONNECT_REFUSED",
    });
    await expectNothingStored();
  });

  it("with a scope the client did not ask for connects nothing", async () => {
    const response = await allow(
      basia,
      await signedQueryFor(basia.browser, clientId),
      world.alfaId,
      { scope: "mcp:read mcp:write" },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
    await expectNothingStored();
  });

  it("for a client that was disabled gives no code and announces nothing", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    await changeClient({ disabled: true });

    logs = captureLogs();

    const response = await allow(basia, oauthQuery, world.alfaId);

    expect(await response.json()).toEqual({
      redirect: true,
      url: "/oauth/error",
    });
    expect(refusalLines(logs)).toEqual([
      { level: "warn", attributes: { clientId, errorCode: "client_disabled" } },
    ]);
    expect(await storedCodes()).toBe(0);
    expect(seenEvents).toEqual([]);
  });
});

describe("the event of a connection", () => {
  async function announceAfterApproval(returned: unknown): Promise<void> {
    await runWithRequestState(new WeakMap(), async () => {
      await consentApproval.set({
        userId: world.basiaId,
        clientId,
        organizationId: world.alfaId,
        scopes: ["mcp:read"],
      });
      await announceConnection("/oauth2/consent", returned);
    });
  }

  it("is not sent when the person is sent to a page of the app again", async () => {
    await announceAfterApproval({
      redirect: true,
      url: "/oauth/consent?client_id=client-1",
    });

    expect(seenEvents).toEqual([]);
  });

  it.each([undefined, null, {}, { url: 5 }, { url: "not an address" }])(
    "is not sent when the library answers with %j",
    async (returned) => {
      await announceAfterApproval(returned);

      expect(seenEvents).toEqual([]);
    },
  );

  it("is not sent for a code that no approval of this request gave", async () => {
    await runWithRequestState(new WeakMap(), () =>
      announceConnection("/oauth2/authorize", {
        redirect: true,
        url: "https://client.example/cb?code=code-1",
      }),
    );

    expect(seenEvents).toEqual([]);
  });

  it("has no name when the client was deleted at the same moment", async () => {
    await prisma.oauthClient.delete({ where: { clientId } });

    await announceAfterApproval({
      redirect: true,
      url: "https://client.example/cb?code=code-1",
    });

    await vi.waitFor(() => expect(seenEvents).toHaveLength(1));
    expect(seenEvents).toEqual([
      expect.objectContaining({
        name: "mcp.connected",
        payload: {
          userId: world.basiaId,
          clientId,
          clientName: null,
          scopes: ["mcp:read"],
        },
      }),
    ]);
  });
});

describe("a choice of an organization", () => {
  it("is still valid after exactly ten minutes", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await storeSelection({
      sessionId: await anna.sessionId(),
      clientId,
      userId: world.annaId,
      organizationId: world.alfaId,
      createdAt: new Date("2027-01-15T09:50:00.000Z"),
    });

    expect((await continued(anna, oauthQuery)).pathname).toBe("/oauth/consent");
  });

  it.each([
    ["nothing", undefined],
    ["an empty object", {}],
    ["no organization", { oauthQuery: "" }],
    ["an object as the organization", { oauthQuery: "a", organizationId: {} }],
  ])(
    "with %s as the input is refused as an answer, not as a failure of the app",
    async (_label, input) => {
      logs = captureLogs({ level: "debug" });

      expect(await chooseWith(anna, input)).toEqual({
        success: false,
        code: "mcp.connect-failed",
        error: "Could not save your choice. Try again.",
      });

      expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
      expect(await storedSelections()).toEqual([]);
    },
  );
});

describe("the organizations sent to the picker", () => {
  it("carry only their id, name and whether the person may connect there, next to the name of the app", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    serverRequest.headers = await anna.requestHeaders();

    expect(await getOrganizationPickerQuery(oauthQuery, "en")).toEqual({
      refusal: null,
      data: {
        clientName: "Claude",
        organizations: [
          { id: world.alfaId, name: "Alfa", mayConnect: true },
          { id: world.betaId, name: "Beta", mayConnect: true },
        ],
      },
    });
  });
});

describe("the reference of a person who may not connect", () => {
  it("is a new value each time, which no stored consent has", async () => {
    const signedInPerson = {
      user: { id: world.basiaId },
      session: { id: await basia.sessionId() },
    };
    const reference = async (): Promise<string> =>
      runWithRequestState(new WeakMap(), () =>
        consentReference(signedInPerson),
      );

    const first = await reference();
    const second = await reference();

    expect(first).toMatch(REFUSED_REFERENCE);
    expect(second).toMatch(REFUSED_REFERENCE);
    expect(second).not.toBe(first);
  });
});

describe("the organization in a token", () => {
  it("is the one of the consent for its member", async () => {
    expect(
      await organizationClaims({
        user: { id: world.basiaId },
        referenceId: world.alfaId,
      }),
    ).toEqual({ org_id: world.alfaId });
  });

  it.each([
    ["no user", () => ({ referenceId: world.alfaId })],
    ["a deleted user", () => ({ user: null, referenceId: world.alfaId })],
    ["no reference", () => ({ user: { id: world.basiaId } })],
    [
      "an empty reference",
      () => ({ user: { id: world.basiaId }, referenceId: "" }),
    ],
    ["neither", () => ({})],
  ])("is refused as an invalid grant for %s", async (_label, input) => {
    await expect(organizationClaims(input())).rejects.toMatchObject({
      status: "BAD_REQUEST",
      body: {
        error: "invalid_grant",
        error_description:
          "the user can no longer connect in this organization",
      },
    });
  });
});
