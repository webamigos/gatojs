import {
  afterAll,
  afterEach,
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

import { prisma } from "@/shared/lib/prisma";
import {
  addGlobalUser,
  addMember,
  addressFor,
  ANNA,
  BASIA,
  continued,
  impersonated,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  storedSelections,
  storeSelection,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  registeredClientId,
  signedQueryFor,
  storeConsent,
  storedCodes,
} from "./oauth-flow-fixture";
import { chooseWith } from "./server-request-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const SECONDS_AGO_599 = new Date("2027-01-15T09:50:01.000Z");
const SECONDS_AGO_601 = new Date("2027-01-15T09:49:59.000Z");
const AN_HOUR_AGO = new Date("2027-01-15T09:00:00.000Z");
const SECONDS_LATER_601 = new Date("2027-01-15T10:10:01.000Z");
const UNKNOWN_ORGANIZATION = "0190a000-0000-4000-8000-000000000009";

const NOT_ALLOWED = {
  success: false,
  code: "mcp.connect-not-allowed",
  error: "You cannot connect AI apps in this organization.",
};
const EXPIRED = {
  success: false,
  code: "mcp.connect-expired",
  error: "This link has expired or is not valid. Start again from your AI app.",
};

let world: World;
let clientId: string;
let anna: Visitor;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world = await seedWorld();
  clientId = await registeredClientId();
  anna = await signedIn(ANNA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("where the flow goes after a sign-in", () => {
  it("is the consent for the only membership", async () => {
    const address = await addressFor(await signedIn(BASIA), clientId);

    expect(address.pathname).toBe("/oauth/consent");
  });

  it("is the picker for two memberships", async () => {
    const address = await addressFor(anna, clientId);

    expect(address.pathname).toBe("/oauth/organization");
    expect(await storedSelections()).toEqual([]);
  });

  it("is the picker for a user without any membership", async () => {
    await removeMember(world.alfaId, world.basiaId);

    const address = await addressFor(await signedIn(BASIA), clientId);

    expect(address.pathname).toBe("/oauth/organization");
  });

  it("counts the memberships of a superadmin, not the organizations", async () => {
    await addGlobalUser("adam@example.com", "superadmin", [world.betaId]);
    await addGlobalUser("ewa@example.com", "superadmin", []);

    const one = await addressFor(await signedIn("adam@example.com"), clientId);
    const none = await addressFor(await signedIn("ewa@example.com"), clientId);

    expect([one.pathname, none.pathname]).toEqual([
      "/oauth/consent",
      "/oauth/organization",
    ]);
  });

  it("asks again on a new connection while the last choice is still valid", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });
    await storeConsent({
      clientId,
      userId: world.annaId,
      organizationId: world.alfaId,
    });

    const address = await addressFor(anna, clientId);

    expect(address.pathname).toBe("/oauth/organization");
    expect(await storedCodes()).toBe(0);
  });
});

describe("going on from the picker", () => {
  it("returns to the picker when nothing was chosen", async () => {
    const address = await addressFor(anna, clientId);

    const next = await continued(anna, queryOf(address));

    expect(next.pathname).toBe("/oauth/organization");
  });

  it("opens the consent after a choice", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));

    const result = await chooseWith(anna, {
      oauthQuery,
      organizationId: world.alfaId,
    });

    expect(result).toMatchObject({ success: true });
    expect((await continued(anna, oauthQuery)).pathname).toBe("/oauth/consent");
  });

  it.each([
    ["599", SECONDS_AGO_599, "/oauth/consent"],
    ["601", SECONDS_AGO_601, "/oauth/organization"],
  ])(
    "with a choice made %s seconds ago opens the right page",
    async (_seconds, createdAt, page) => {
      const oauthQuery = queryOf(await addressFor(anna, clientId));
      await storeSelection({
        sessionId: await anna.sessionId(),
        clientId,
        userId: world.annaId,
        organizationId: world.alfaId,
        createdAt,
      });

      expect((await continued(anna, oauthQuery)).pathname).toBe(page);
    },
  );

  it("does not use the choice of another session of the same user", async () => {
    const otherBrowser = await signedIn(ANNA);
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(otherBrowser, {
      oauthQuery,
      organizationId: world.alfaId,
    });
    expect(await storedSelections()).toHaveLength(1);

    expect((await continued(anna, oauthQuery)).pathname).toBe(
      "/oauth/organization",
    );
  });

  it("does not use the choice made for another client", async () => {
    const otherClient = await registeredClientId();
    await chooseWith(anna, {
      oauthQuery: queryOf(await addressFor(anna, otherClient)),
      organizationId: world.alfaId,
    });
    expect(await storedSelections()).toHaveLength(1);
    const oauthQuery = queryOf(await addressFor(anna, clientId));

    expect((await continued(anna, oauthQuery)).pathname).toBe(
      "/oauth/organization",
    );
  });

  it("does not use a choice stored for another user under the same session", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await storeSelection({
      sessionId: await anna.sessionId(),
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
      createdAt: NOW,
    });

    expect((await continued(anna, oauthQuery)).pathname).toBe(
      "/oauth/organization",
    );
  });

  it("does not use a stored organization the user is not a member of", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await storeSelection({
      sessionId: await anna.sessionId(),
      clientId,
      userId: world.annaId,
      organizationId: world.gammaId,
      createdAt: NOW,
    });

    expect((await continued(anna, oauthQuery)).pathname).toBe(
      "/oauth/organization",
    );
  });

  it("gives no code for the organization that is left when the chosen one is gone", async () => {
    await storeConsent({
      clientId,
      userId: world.annaId,
      organizationId: world.betaId,
    });
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });
    await removeMember(world.alfaId, world.annaId);

    const next = await continued(anna, oauthQuery);

    expect(next.origin).toBe("http://localhost:3000");
    expect(await storedCodes()).toBe(0);
  });

  it("uses the last of two choices", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(anna, { oauthQuery, organizationId: world.betaId });
    vi.setSystemTime(new Date("2027-01-15T10:00:01.000Z"));
    await chooseWith(anna, { oauthQuery, organizationId: world.alfaId });

    expect(await storedSelections()).toEqual([
      {
        sessionId: await anna.sessionId(),
        clientId,
        userId: world.annaId,
        organizationId: world.alfaId,
        createdAt: new Date("2027-01-15T10:00:01.000Z"),
      },
    ]);
  });
});

describe("choosing an organization", () => {
  let oauthQuery: string;

  beforeEach(async () => {
    oauthQuery = queryOf(await addressFor(anna, clientId));
    expect(oauthQuery).toContain("sig=");
  });

  it("stores who chose what for which client, with the time of the app", async () => {
    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.betaId }),
    ).toMatchObject({ success: true });

    expect(await storedSelections()).toEqual([
      {
        sessionId: await anna.sessionId(),
        clientId,
        userId: world.annaId,
        organizationId: world.betaId,
        createdAt: NOW,
      },
    ]);
  });

  it("works the same when it is sent twice at once", async () => {
    const input = { oauthQuery, organizationId: world.alfaId };

    const results = await Promise.all([
      chooseWith(anna, input),
      chooseWith(anna, input),
    ]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
    expect(await storedSelections()).toHaveLength(1);
  });

  it("refuses an organization the user is not a member of, and stores nothing", async () => {
    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.gammaId }),
    ).toEqual(NOT_ALLOWED);

    expect(await storedSelections()).toEqual([]);
  });

  it.each([
    ["an organization that does not exist", UNKNOWN_ORGANIZATION],
    ["an id that is not a UUID", "alfa"],
  ])("answers the same for %s", async (_label, organizationId) => {
    expect(await chooseWith(anna, { oauthQuery, organizationId })).toEqual(
      NOT_ALLOWED,
    );

    expect(await storedSelections()).toEqual([]);
  });

  it("refuses a superadmin an organization without a membership", async () => {
    await addGlobalUser("adam@example.com", "superadmin", [
      world.betaId,
      world.gammaId,
    ]);
    const adam = await signedIn("adam@example.com");

    expect(
      await chooseWith(adam, { oauthQuery, organizationId: world.alfaId }),
    ).toEqual(NOT_ALLOWED);
    expect(
      await chooseWith(adam, {
        oauthQuery,
        organizationId: world.alfaId,
        confirmation: {
          serviceModeConfirmed: true,
          organizationId: world.alfaId,
        },
      }),
    ).toEqual(NOT_ALLOWED);

    expect(await storedSelections()).toEqual([]);
  });

  it("checks the membership in the database, not the one of the sign-in", async () => {
    await removeMember(world.betaId, world.annaId);

    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.betaId }),
    ).toEqual(NOT_ALLOWED);

    expect(await storedSelections()).toEqual([]);
  });

  it("is refused while acting as another user", async () => {
    const actingAsAnna = await impersonated(world.annaId);
    expect(await actingAsAnna.browser.signedInEmail()).toBe(ANNA);

    expect(
      await chooseWith(actingAsAnna, {
        oauthQuery,
        organizationId: world.alfaId,
      }),
    ).toEqual({
      success: false,
      code: "mcp.connect-impersonating",
      error:
        "Connecting AI apps is not available while you act as another user.",
    });

    expect(await storedSelections()).toEqual([]);
  });

  it("is refused without a session", async () => {
    expect(
      await chooseWith(visitorWithoutSession(), {
        oauthQuery,
        organizationId: world.alfaId,
      }),
    ).toMatchObject({ success: false, code: "core.session-expired" });

    expect(await storedSelections()).toEqual([]);
  });

  it("is refused to a session that was ended but is still in the cookie cache", async () => {
    await prisma.session.deleteMany({ where: { userId: world.annaId } });

    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.alfaId }),
    ).toMatchObject({ success: false, code: "core.session-expired" });

    expect(await storedSelections()).toEqual([]);
  });

  it("is refused to a suspended user", async () => {
    await prisma.user.update({
      where: { id: world.annaId },
      data: { banned: true },
    });

    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.alfaId }),
    ).toMatchObject({ success: false });

    expect(await storedSelections()).toEqual([]);
  });

  it("is refused after the signed link has expired", async () => {
    vi.setSystemTime(SECONDS_LATER_601);

    expect(
      await chooseWith(anna, { oauthQuery, organizationId: world.alfaId }),
    ).toEqual(EXPIRED);

    expect(await storedSelections()).toEqual([]);
  });

  it("takes the client only from the signed link", async () => {
    const otherClient = await registeredClientId();

    expect(
      await chooseWith(anna, {
        oauthQuery: oauthQuery.replace(clientId, otherClient),
        organizationId: world.alfaId,
      }),
    ).toEqual(EXPIRED);
    expect(
      await chooseWith(anna, {
        oauthQuery,
        organizationId: world.alfaId,
        clientId: otherClient,
        sessionId: "0190a000-0000-4000-8000-000000000001",
        userId: world.basiaId,
      }),
    ).toMatchObject({ success: expect.any(Boolean) });

    expect(
      (await storedSelections()).filter(
        (row) => row.clientId !== clientId || row.userId !== world.annaId,
      ),
    ).toEqual([]);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a text", "alfa"],
    ["an empty object", {}],
    ["no organization", { oauthQuery: "" }],
    ["a list as the link", { oauthQuery: ["a"], organizationId: "alfa" }],
    ["an object as the organization", { oauthQuery: "a", organizationId: {} }],
  ])("refuses %s as the input", async (_label, input) => {
    expect(await chooseWith(anna, input)).toMatchObject({
      success: false,
      error: expect.stringMatching(/\S/),
    });

    expect(await storedSelections()).toEqual([]);
  });

  it("answers with a refusal, without details, when the database fails", async () => {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "mcp_connect_selections" RENAME TO "mcp_connect_selections_away"',
    );
    try {
      const result = await chooseWith(anna, {
        oauthQuery,
        organizationId: world.alfaId,
      });

      expect(result).toEqual({
        success: false,
        code: "mcp.connect-failed",
        error: "Could not save your choice. Try again.",
      });
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "mcp_connect_selections_away" RENAME TO "mcp_connect_selections"',
      );
    }
  });
});

describe("choices nobody needs any more", () => {
  it("are removed by the next choice of the same session", async () => {
    const sessionId = await anna.sessionId();
    const otherAnna = await signedIn(ANNA);
    const otherSessionId = await otherAnna.sessionId();
    const own = { sessionId, userId: world.annaId };
    const recentClient = await registeredClientId();
    const clientOfTheOtherBrowser = await registeredClientId();
    await storeSelection({
      ...own,
      clientId: await registeredClientId(),
      organizationId: world.alfaId,
      createdAt: SECONDS_AGO_601,
    });
    await storeSelection({
      ...own,
      clientId: await registeredClientId(),
      organizationId: world.betaId,
      createdAt: AN_HOUR_AGO,
    });
    await storeSelection({
      ...own,
      clientId: recentClient,
      organizationId: world.betaId,
      createdAt: SECONDS_AGO_599,
    });
    await storeSelection({
      sessionId: otherSessionId,
      userId: world.annaId,
      clientId: clientOfTheOtherBrowser,
      organizationId: world.alfaId,
      createdAt: SECONDS_AGO_599,
    });

    await chooseWith(anna, {
      oauthQuery: queryOf(await addressFor(anna, clientId)),
      organizationId: world.alfaId,
    });

    expect(
      (await storedSelections()).map((row) => row.clientId).sort(),
    ).toEqual([clientOfTheOtherBrowser, clientId, recentClient].sort());
  });

  it("go away with the user and with the organization", async () => {
    const base = { clientId, createdAt: NOW };
    await storeSelection({
      ...base,
      sessionId: await anna.sessionId(),
      userId: world.annaId,
      organizationId: world.betaId,
    });
    await storeSelection({
      ...base,
      sessionId: "0190a000-0000-4000-8000-000000000001",
      userId: world.basiaId,
      organizationId: world.alfaId,
    });
    expect(await storedSelections()).toHaveLength(2);

    await prisma.organization.delete({ where: { id: world.betaId } });
    expect((await storedSelections()).map(({ userId }) => userId)).toEqual([
      world.basiaId,
    ]);
    await prisma.user.delete({ where: { id: world.basiaId } });
    expect(await storedSelections()).toEqual([]);
  });
});

describe("a member who joined a second organization in the middle of the flow", () => {
  it("has to choose before the consent can be given", async () => {
    const basia = await signedIn(BASIA);
    const oauthQuery = await signedQueryFor(basia.browser, clientId);
    await addMember(world.betaId, world.basiaId, "member");

    const response = await basia.browser.post("/oauth2/consent", {
      accept: true,
      organization_id: world.betaId,
      oauth_query: oauthQuery,
    });

    expect(response.status).toBe(403);
    expect(await storedCodes()).toBe(0);
  });
});
