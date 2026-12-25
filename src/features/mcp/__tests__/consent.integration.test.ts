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
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});

import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  addMember,
  addressFor,
  allow,
  ANNA,
  BASIA,
  continued,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  storeSelection,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  authorizePath,
  codeOf,
  exchangeCode,
  nextAddress,
  refresh,
  registeredClientId,
  rowsOf,
  signedQueryFor,
  storeConsent,
  storedCodes,
  type TokenAnswer,
} from "./oauth-flow-fixture";
import { chooseWith } from "./server-request-fixture";

const SELECTION_REASON = "mcp: the organization chosen for this connection";
const CHOSEN_AT = new Date("2027-01-15T10:00:00.000Z");
const SECONDS_LATER_599 = new Date("2027-01-15T10:09:59.000Z");
const MINUTES_LATER_10 = new Date("2027-01-15T10:10:00.000Z");
const MILLISECOND_PAST_10_MINUTES = new Date("2027-01-15T10:10:00.001Z");

const seenEvents: unknown[] = [];
const audits: AuditEvent[] = [];

let world: World;
let clientId: string;
let anna: Visitor;
let basia: Visitor;
let logs: LogCapture | undefined;

async function consentQueryFor(
  visitor: Visitor,
  organizationId: string,
  client: string = clientId,
): Promise<string> {
  const oauthQuery = queryOf(await addressFor(visitor, client));
  const chosen = await chooseWith(visitor, { oauthQuery, organizationId });
  expect(chosen).toMatchObject({ success: true });
  const address = await continued(visitor, oauthQuery);
  expect(address.pathname).toBe("/oauth/consent");
  return queryOf(address);
}

async function consentQueryOfAnOldChoice(): Promise<string> {
  vi.useFakeTimers({ toFake: ["Date"], now: CHOSEN_AT });
  anna = await signedIn(ANNA);
  const oauthQuery = queryOf(await addressFor(anna, clientId));
  await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });
  vi.setSystemTime(SECONDS_LATER_599);
  return queryOf(await continued(anna, oauthQuery));
}

async function codeFor(
  visitor: Visitor,
  organizationId: string,
): Promise<string> {
  const response = await allow(
    visitor,
    await consentQueryFor(visitor, organizationId),
    organizationId,
  );
  const code = await codeOf(response);
  expect(code).toMatch(/^[a-zA-Z0-9]{32}$/);
  return code ?? "";
}

async function tokensOf(response: Response): Promise<TokenAnswer> {
  expect(response.status).toBe(200);
  return (await response.json()) as TokenAnswer;
}

function claimsOf({ access_token: jwt }: TokenAnswer): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

async function expectNoToken(response: Response): Promise<void> {
  expect(response.status).toBe(400);
  const body = (await response.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ error: "invalid_grant" });
  expect(body).not.toHaveProperty("access_token");
  expect(body).not.toHaveProperty("refresh_token");
}

async function expectRefusedConsent(
  response: Response,
  code: string = "MCP_CONNECT_REFUSED",
): Promise<void> {
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code });
  expect(await storedCodes()).toBe(0);
  expect(await rowsOf("oauthConsent")).toEqual([]);
  expect(seenEvents).toEqual([]);
}

beforeAll(() => {
  (auditSinks as unknown[]).push(async (event: AuditEvent) => {
    audits.push(event);
  });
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
  seenEvents.length = 0;
  audits.length = 0;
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

describe("a connection that was allowed", () => {
  it("gives a token for the chosen organization, scope, resource and 900 seconds", async () => {
    const response = await allow(
      anna,
      await consentQueryFor(anna, world.alfaId),
      world.alfaId,
    );

    const address = await nextAddress(response);
    expect(address?.origin).toBe("https://client.example");
    expect(address?.searchParams.get("state")).toBe("state-1");
    const answer = await tokensOf(
      await exchangeCode(clientId, address?.searchParams.get("code") ?? ""),
    );
    expect(answer).toMatchObject({
      expires_in: 900,
      scope: "mcp:read offline_access",
    });
    const claims = claimsOf(answer);
    expect(claims).toMatchObject({
      sub: world.annaId,
      org_id: world.alfaId,
      scope: "mcp:read offline_access",
      aud: "http://localhost:3000/api/mcp",
    });
    expect(Number(claims.exp) - Number(claims.iat)).toBe(900);
  });

  it("may use a choice that is exactly ten minutes old", async () => {
    const consentQuery = await consentQueryOfAnOldChoice();
    vi.setSystemTime(MINUTES_LATER_10);

    const response = await allow(anna, consentQuery, world.alfaId);

    expect(response.status).toBe(200);
    expect(await codeOf(response)).toMatch(/^[a-zA-Z0-9]{32}$/);
  });

  it("acts in the organization that was chosen, not in the active one of the session", async () => {
    await prisma.session.updateMany({
      where: { userId: world.annaId },
      data: { activeOrganizationId: world.alfaId },
    });

    const answer = await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.betaId)),
    );

    expect(claimsOf(answer).org_id).toBe(world.betaId);
  });

  it("needs no choice from a member of one organization", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);

    const response = await allow(basia, oauthQuery, world.alfaId);

    const answer = await tokensOf(
      await exchangeCode(clientId, (await codeOf(response)) ?? ""),
    );
    expect(claimsOf(answer)).toMatchObject({
      sub: world.basiaId,
      org_id: world.alfaId,
    });
  });

  it("is stored once for each organization, with one client", async () => {
    await codeFor(anna, world.alfaId);
    await codeFor(anna, world.betaId);

    const consents = await rowsOf("oauthConsent");
    expect(consents).toHaveLength(2);
    expect(consents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          clientId,
          userId: world.annaId,
          referenceId: world.alfaId,
          scopes: ["mcp:read", "offline_access"],
          resources: ["http://localhost:3000/api/mcp"],
        }),
        expect.objectContaining({
          clientId,
          userId: world.annaId,
          referenceId: world.betaId,
        }),
      ]),
    );
  });

  it("keeps its organization when it is refreshed after another choice", async () => {
    const alfa = await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.alfaId)),
    );
    await codeFor(anna, world.betaId);

    const refreshed = await tokensOf(
      await refresh(clientId, alfa.refresh_token),
    );

    expect(claimsOf(refreshed).org_id).toBe(world.alfaId);
  });

  it("does not multiply when Allow is sent twice", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);

    await allow(anna, oauthQuery, world.alfaId);
    await allow(anna, oauthQuery, world.alfaId);

    expect(await rowsOf("oauthConsent")).toHaveLength(1);
  });

  it("continues without a second consent when the same organization is chosen again", async () => {
    await codeFor(anna, world.alfaId);
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });

    const address = await continued(anna, oauthQuery);

    expect(address.origin).toBe("https://client.example");
    expect(address.searchParams.get("code")).toMatch(/^[a-zA-Z0-9]{32}$/);
  });
});

describe("two organizations with one client", () => {
  it("do not see each other's connection", async () => {
    await codeFor(anna, world.alfaId);

    const betaQuery = await consentQueryFor(anna, world.betaId);
    const basiaAddress = await addressFor(basia, clientId);

    expect(betaQuery).toContain("sig=");
    expect(basiaAddress.pathname).toBe("/oauth/consent");
    expect(await rowsOf("oauthConsent")).toEqual([
      expect.objectContaining({
        userId: world.annaId,
        referenceId: world.alfaId,
      }),
    ]);
  });

  it("keep the token of one when the user leaves the other", async () => {
    const alfa = await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.alfaId)),
    );
    const beta = await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.betaId)),
    );
    await removeMember(world.betaId, world.annaId);

    await expectNoToken(await refresh(clientId, beta.refresh_token));
    const refreshed = await tokensOf(
      await refresh(clientId, alfa.refresh_token),
    );
    expect(claimsOf(refreshed).org_id).toBe(world.alfaId);
  });
});

describe("Allow is refused", () => {
  it("when no organization was chosen, although the page was skipped", async () => {
    const pickerQuery = queryOf(await addressFor(anna, clientId));

    await expectRefusedConsent(await allow(anna, pickerQuery, world.alfaId));
  });

  it("when the consent does not say which organization the page showed", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);

    await expectRefusedConsent(
      await anna.browser.post("/oauth2/consent", {
        accept: true,
        oauth_query: oauthQuery,
      }),
    );
  });

  it("when another tab chose another organization after the page was opened", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);
    await consentQueryFor(anna, world.betaId);

    await expectRefusedConsent(await allow(anna, oauthQuery, world.alfaId));
  });

  it("when the user left the organization after the choice", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);
    await removeMember(world.alfaId, world.annaId);

    await expectRefusedConsent(await allow(anna, oauthQuery, world.alfaId));
  });

  it("when the only organization of the user changed after the page was opened", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    await removeMember(world.alfaId, world.basiaId);
    await addMember(world.betaId, world.basiaId, "member");

    await expectRefusedConsent(await allow(basia, oauthQuery, world.alfaId));
  });

  it("when the user joined a second organization after the page was opened", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    await addMember(world.betaId, world.basiaId, "member");

    await expectRefusedConsent(await allow(basia, oauthQuery, world.alfaId));
  });

  it("when the consent names an organization of somebody else", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);

    await expectRefusedConsent(await allow(basia, oauthQuery, world.gammaId));
  });

  it("when a stored choice names an organization of somebody else", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);
    const [selection] = await prisma.mcpConnectSelection.findMany({
      where: { organizationId: world.alfaId },
    });
    await prisma.mcpConnectSelection.delete({
      where: { id: selection?.id, organizationId: world.alfaId },
    });
    await storeSelection({
      sessionId: await anna.sessionId(),
      clientId,
      userId: world.annaId,
      organizationId: world.gammaId,
      createdAt: new Date(),
    });

    await expectRefusedConsent(await allow(anna, oauthQuery, world.gammaId));
  });

  it("as expired a millisecond after the choice is ten minutes old, although the link is newer", async () => {
    const consentQuery = await consentQueryOfAnOldChoice();
    vi.setSystemTime(MILLISECOND_PAST_10_MINUTES);

    await expectRefusedConsent(
      await allow(anna, consentQuery, world.alfaId),
      "MCP_CONNECT_EXPIRED",
    );
  });
});

describe("Deny", () => {
  it("returns to the client with access_denied and stores nothing", async () => {
    const oauthQuery = await consentQueryFor(anna, world.alfaId);

    const response = await anna.browser.post("/oauth2/consent", {
      accept: false,
      oauth_query: oauthQuery,
    });

    const address = await nextAddress(response);
    expect(address?.origin).toBe("https://client.example");
    expect(address?.pathname).toBe("/cb");
    expect(address?.searchParams.get("error")).toBe("access_denied");
    expect(address?.searchParams.get("state")).toBe("state-1");
    expect(address?.searchParams.has("code")).toBe(false);
    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(await storedCodes()).toBe(0);
    expect(seenEvents).toEqual([]);
  });
});

describe("the event mcp.connected", () => {
  it("is emitted once by Allow, for the chosen organization", async () => {
    const code = await codeFor(anna, world.alfaId);
    await tokensOf(await exchangeCode(clientId, code));

    await vi.waitFor(() => expect(seenEvents.length).toBeGreaterThan(0));
    expect(seenEvents).toEqual([
      expect.objectContaining({
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "mcp.connected",
        scope: "organization",
        organizationId: world.alfaId,
        actorUserId: world.annaId,
        serviceMode: false,
        impersonatedBy: null,
        payload: {
          userId: world.annaId,
          clientId,
          clientName: "Claude",
          scopes: ["mcp:read", "offline_access"],
        },
      }),
    ]);
  });

  it("leaves one audit entry with the person, the name and the access", async () => {
    await codeFor(anna, world.alfaId);

    await vi.waitFor(() => expect(audits.length).toBeGreaterThan(0));
    expect(audits).toEqual([
      {
        organizationId: world.alfaId,
        actorUserId: world.annaId,
        serviceMode: false,
        impersonatedBy: null,
        action: "mcp.connected",
        entityType: "mcp_connection",
        entityId: clientId,
        newData: {
          userId: world.annaId,
          clientName: "Claude",
          scopes: ["mcp:read", "offline_access"],
        },
      },
    ]);
  });

  it("names what was granted when the user allowed less", async () => {
    await allow(anna, await consentQueryFor(anna, world.alfaId), world.alfaId, {
      scope: "mcp:read",
    });

    await vi.waitFor(() => expect(seenEvents).toHaveLength(1));
    expect(seenEvents).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ scopes: ["mcp:read"] }),
      }),
    ]);
  });

  it.each([
    ["no name", undefined, null],
    ["a name of invisible characters", "\u202e\u200b", null],
    ["a name with a hidden direction change", "Cla\u202eude", "Claude"],
  ])("carries a clean name for %s", async (_label, sent, clientName) => {
    clientId = await registeredClientId({ client_name: sent });

    await codeFor(anna, world.alfaId);

    await vi.waitFor(() => expect(seenEvents).toHaveLength(1));
    expect(seenEvents).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ clientName }),
      }),
    ]);
  });

  it("is not emitted when a stored consent is used again", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });

    const code = await codeOf(await basia.browser.get(authorizePath(clientId)));

    expect((await exchangeCode(clientId, code ?? "")).status).toBe(200);
    expect(seenEvents).toEqual([]);
  });
});

describe("between the consent and the token", () => {
  it("a removed member loses the token", async () => {
    const code = await codeFor(anna, world.alfaId);
    await removeMember(world.alfaId, world.annaId);

    await expectNoToken(await exchangeCode(clientId, code));
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it("a deleted organization loses the token", async () => {
    const code = await codeFor(anna, world.alfaId);
    await prisma.organization.delete({ where: { id: world.alfaId } });

    await expectNoToken(await exchangeCode(clientId, code));
  });

  it.each([
    ["without an end", null],
    ["until 2999", new Date("2999-01-01T00:00:00.000Z")],
  ])("a user suspended %s loses the token", async (_label, banExpires) => {
    const code = await codeFor(anna, world.alfaId);
    await prisma.user.update({
      where: { id: world.annaId },
      data: { banned: true, banExpires },
    });

    await expectNoToken(await exchangeCode(clientId, code));
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it("a suspension that already ended takes nothing away", async () => {
    const code = await codeFor(anna, world.alfaId);
    await prisma.user.update({
      where: { id: world.annaId },
      data: {
        banned: true,
        banExpires: new Date("2020-01-01T00:00:00.000Z"),
      },
    });

    expect((await exchangeCode(clientId, code)).status).toBe(200);
  });

  it("an ended session loses the token", async () => {
    const code = await codeFor(anna, world.alfaId);
    await prisma.session.deleteMany({ where: { userId: world.annaId } });

    const response = await exchangeCode(clientId, code);

    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty("access_token");
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });
});

describe("after the token", () => {
  it.each([
    ["a removed member", () => removeMember(world.alfaId, world.annaId)],
    [
      "a suspended user",
      () =>
        prisma.user.update({
          where: { id: world.annaId },
          data: { banned: true },
        }),
    ],
  ])("%s gets no new one from a refresh", async (_label, change) => {
    const answer = await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.alfaId)),
    );
    await change();

    await expectNoToken(await refresh(clientId, answer.refresh_token));
  });
});

describe("a session that was ended but is still in the cookie cache", () => {
  it("cannot turn a code into a token", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });
    await basia.browser.get("/get-session");
    expect((await basia.requestHeaders()).get("cookie")).toContain(
      "better-auth.session_data=",
    );
    await prisma.session.deleteMany({ where: { userId: world.basiaId } });

    const code = await codeOf(await basia.browser.get(authorizePath(clientId)));
    const response = await exchangeCode(clientId, code ?? "missing");

    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty("access_token");
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });

  it("cannot store a consent", async () => {
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    await prisma.session.deleteMany({ where: { userId: world.basiaId } });

    const response = await allow(basia, oauthQuery, world.alfaId);

    expect(await codeOf(response)).toBeNull();
    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(seenEvents).toEqual([]);
  });
});

describe("a stored consent without an organization", () => {
  it("gives no token", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: null,
    });

    const address = await addressFor(basia, clientId);

    expect(address.pathname).toBe("/oauth/consent");
    expect(await storedCodes()).toBe(0);
  });
});

describe("a stored consent for an organization the user has left", () => {
  it("gives no code", async () => {
    await storeConsent({
      clientId,
      userId: world.annaId,
      organizationId: world.alfaId,
    });
    await removeMember(world.alfaId, world.annaId);

    const address = await addressFor(anna, clientId);

    expect(address.pathname).toBe("/oauth/consent");
    expect(await storedCodes()).toBe(0);
  });
});

describe("the tenant scope", () => {
  it("is left only for the stored choice, with the reason from the spec", async () => {
    logs = captureLogs({ level: "debug" });

    await tokensOf(
      await exchangeCode(clientId, await codeFor(anna, world.alfaId)),
    );

    const exits = (logs?.records ?? [])
      .filter(
        ({ message }) =>
          message ===
          "Query without organization filter inside withoutTenantScope",
      )
      .map(({ attributes }) => attributes as Record<string, unknown>)
      .filter(
        ({ model, reason }) =>
          model === "McpConnectSelection" || String(reason).startsWith("mcp"),
      );
    expect(exits.length).toBeGreaterThan(0);
    for (const exit of exits) {
      expect(exit).toMatchObject({
        model: "McpConnectSelection",
        reason: SELECTION_REASON,
      });
    }
  });
});
