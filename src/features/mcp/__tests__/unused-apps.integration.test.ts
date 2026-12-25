import { inspect } from "node:util";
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
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("./grant-race-fixture")).withWatchedSteps(
    await importOriginal(),
  ),
);

import { auth } from "@/shared/lib/auth";
import { emitEvent } from "@/shared/lib/events/emit-event";
import { prisma } from "@/shared/lib/prisma";
import { pause } from "@/test/integration/pause";
import { captureLogs, type LogCapture } from "@/test/logs";
import { actIn, connectApp, disconnectWith } from "./connected-app-fixture";
import { ANNA, seedWorld, signedIn, type World } from "./consent-world-fixture";
import {
  allowDeletes,
  failDeletesFrom,
  slowDownDeletesFrom,
} from "./delete-triggers-fixture";
import { changeBeforeStep } from "./grant-race-fixture";
import {
  register,
  registeredClientId,
  send,
  storeConsent,
} from "./oauth-flow-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const YESTERDAY = new Date("2027-01-14T10:00:00.000Z");
const DAYS_AGO_29 = new Date("2026-12-17T10:00:00.000Z");
const DAYS_AGO_30 = new Date("2026-12-16T10:00:00.000Z");
const JUST_OVER_30_DAYS_AGO = new Date("2026-12-16T09:59:59.999Z");
const DAYS_AGO_31 = new Date("2026-12-15T10:00:00.000Z");
const DAYS_AGO_60 = new Date("2026-11-16T10:00:00.000Z");
const YESTERDAY_AND_30_DAYS = new Date("2027-02-13T10:00:00.000Z");
const YESTERDAY_AND_31_DAYS = new Date("2027-02-14T10:00:00.000Z");
const MOST_STEPS = 12;
const REGISTRATION_WAIT_MS = 5_000;

interface StoredApp {
  createdAt?: Date;
  updatedAt?: Date;
  disabled?: boolean | null;
  skipConsent?: boolean | null;
}

let world: World;
let logs: LogCapture | undefined;

async function storeApps(apps: Record<string, StoredApp>): Promise<void> {
  await prisma.oauthClient.createMany({
    data: Object.entries(apps).map(([clientId, stored]) => {
      const { createdAt = DAYS_AGO_31, updatedAt = createdAt } = stored;
      return {
        ...stored,
        clientId,
        name: "Private app of Zofia",
        redirectUris: ["https://client.example/cb"],
        createdAt,
        updatedAt,
      };
    }),
  });
}

async function storedApps(): Promise<string[]> {
  const rows = await prisma.oauthClient.findMany({
    select: { clientId: true },
  });
  return rows.map(({ clientId }) => clientId).sort();
}

function consentOf(clientId: string) {
  return { clientId, userId: world.basiaId, organizationId: world.alfaId };
}

function consentRow(clientId: string) {
  return {
    clientId,
    userId: world.basiaId,
    referenceId: world.alfaId,
    scopes: ["mcp:read"],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function appsOnePerMinute(count: number): Record<string, StoredApp> {
  const first = new Date("2026-11-01T10:00:00.000Z").getTime();
  return Object.fromEntries(
    Array.from({ length: count }, (_app, index) => [
      `app ${String(index + 1).padStart(3, "0")}`,
      { createdAt: new Date(first + index * 60_000) },
    ]),
  );
}

function linesOfTheModule() {
  return (logs?.records ?? []).filter(({ message }) =>
    message.startsWith("[MCP]"),
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await allowDeletes();
  world = await seedWorld();
});

afterEach(async () => {
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
  await allowDeletes();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a registration", () => {
  it.each([
    ["31 days ago", DAYS_AGO_31, false],
    ["a millisecond over 30 days ago", JUST_OVER_30_DAYS_AGO, false],
    ["exactly 30 days ago", DAYS_AGO_30, true],
    ["29 days ago", DAYS_AGO_29, true],
  ])(
    "finds an app without a consent, last used %s",
    async (_label, usedAt, isKept) => {
      await storeApps({ "an app": { createdAt: usedAt } });

      const added = await registeredClientId();

      expect(await storedApps()).toEqual(
        isKept ? [added, "an app"].sort() : [added],
      );
    },
  );

  it("counts the later of the creation and the last change as the last use", async () => {
    await storeApps({
      "changed 29 days ago": {
        createdAt: DAYS_AGO_60,
        updatedAt: DAYS_AGO_29,
      },
      "created 29 days ago": {
        createdAt: DAYS_AGO_29,
        updatedAt: DAYS_AGO_60,
      },
      "changed 31 days ago": {
        createdAt: DAYS_AGO_60,
        updatedAt: DAYS_AGO_31,
      },
    });

    const added = await registeredClientId();

    expect(await storedApps()).toEqual(
      ["changed 29 days ago", "created 29 days ago", added].sort(),
    );
  });

  it("deletes an app that was registered here 31 days ago and never connected", async () => {
    vi.setSystemTime(DAYS_AGO_31);
    const old = await registeredClientId();
    vi.setSystemTime(DAYS_AGO_30);
    const younger = await registeredClientId();
    expect(await storedApps()).toEqual([old, younger].sort());

    vi.setSystemTime(NOW);
    const added = await registeredClientId();

    expect(await storedApps()).toEqual([younger, added].sort());
  });

  it("keeps an old app with a consent of anybody, and deletes the one next to it", async () => {
    await storeApps({ connected: {}, unused: {} });
    await storeConsent(consentOf("connected"));

    const added = await registeredClientId();

    expect(await storedApps()).toEqual([added, "connected"].sort());
    expect(await prisma.oauthConsent.count()).toBe(1);
  });

  it("keeps an app that somebody blocked or created by hand", async () => {
    await storeApps({
      blocked: { disabled: true },
      "created by hand": { skipConsent: true },
      "blocked and created by hand": { disabled: true, skipConsent: true },
      plain: { disabled: false, skipConsent: false },
      "without both values": { disabled: null, skipConsent: null },
    });

    const added = await registeredClientId();

    expect(await storedApps()).toEqual(
      [
        "blocked",
        "blocked and created by hand",
        "created by hand",
        added,
      ].sort(),
    );
  });

  it("deletes the 100 oldest of 101 unused apps, and the next one deletes the last", async () => {
    await storeApps(appsOnePerMinute(101));

    const first = await registeredClientId();
    expect(await storedApps()).toEqual(["app 101", first].sort());

    const second = await registeredClientId();
    expect(await storedApps()).toEqual([first, second].sort());
  });

  it("reaches an unused app behind 100 older ones that have to stay", async () => {
    const older = appsOnePerMinute(100);
    await storeApps({ ...older, unused: {} });
    await prisma.oauthConsent.createMany({
      data: Object.keys(older).map(consentRow),
    });

    await registeredClientId();

    const left = await storedApps();
    expect(left).toHaveLength(101);
    expect(left).not.toContain("unused");
  });

  it("answers only after the unused apps are gone", async () => {
    await storeApps({ unused: {} });
    await slowDownDeletesFrom("oauth_clients");

    const added = await registeredClientId();

    expect(await storedApps()).toEqual([added]);
  });

  it("works for two apps at the same time", async () => {
    await storeApps(appsOnePerMinute(20));

    const added = await Promise.all([
      registeredClientId(),
      registeredClientId(),
    ]);

    expect(await storedApps()).toEqual([...added].sort());
  });
});

describe("a registration that is refused", () => {
  beforeEach(async () => {
    await storeApps({ unused: {} });
  });

  it("because of its data deletes nothing", async () => {
    const response = await register({ redirect_uris: ["http://evil.example"] });

    expect(response.status).toBe(400);
    expect(await storedApps()).toEqual(["unused"]);
  });

  it("because the library does not accept it deletes nothing", async () => {
    const response = await register({ grant_types: ["password"] });

    expect(response.status).toBe(400);
    expect(await storedApps()).toEqual(["unused"]);
  });

  it("because of the limit of its address deletes nothing", async () => {
    const { rateLimit } = await auth.$context;
    const { enabled } = rateLimit;
    rateLimit.enabled = true;
    const headers = { "x-forwarded-for": "198.51.100.77" };
    try {
      for (let call = 0; call < 30; call += 1) {
        await send("/oauth2/register", { method: "POST", body: {}, headers });
      }

      const response = await send("/oauth2/register", {
        method: "POST",
        body: {
          redirect_uris: ["https://client.example/cb"],
          token_endpoint_auth_method: "none",
        },
        headers,
      });

      expect(response.status).toBe(429);
      expect(await storedApps()).toEqual(["unused"]);
    } finally {
      rateLimit.enabled = enabled;
    }
  });
});

describe("a cleanup that fails", () => {
  it("does not fail the registration and leaves one warning without personal data", async () => {
    await storeApps({ unused: {} });
    await failDeletesFrom("oauth_clients");
    logs = captureLogs();

    const response = await register();
    const { client_id: added } = (await response.json()) as {
      client_id: string;
    };

    expect(response.status).toBe(201);
    expect(await storedApps()).toEqual([added, "unused"].sort());
    expect(linesOfTheModule().map(({ level }) => level)).toEqual(["warn"]);
    expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    expect(inspect(logs.records, { depth: 20 })).not.toMatch(
      /Zofia|cannot delete|client\.example/,
    );
  });

  it("is made up for by the next registration", async () => {
    await storeApps({ unused: {} });
    await failDeletesFrom("oauth_clients");
    const first = await registeredClientId();
    await allowDeletes();

    const second = await registeredClientId();

    expect(await storedApps()).toEqual([first, second].sort());
  });
});

describe("a consent given while a registration deletes unused apps", () => {
  async function registerWhileConsentIsOpen(
    end: "commit" | "roll back",
  ): Promise<unknown> {
    const opened = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const consent = prisma
      .$transaction(
        async (tx) => {
          await tx.oauthConsent.create({ data: consentRow("in flight") });
          opened.resolve();
          await released.promise;
          if (end === "roll back") {
            throw new Error("rolled back");
          }
        },
        { timeout: 20_000 },
      )
      .catch((error: Error) => error.message);
    await opened.promise;
    const registration = register();
    const answer = await Promise.race([
      registration.then(({ status }) => status),
      pause(REGISTRATION_WAIT_MS).then(() => "waited for the consent"),
    ]);
    const appsMeanwhile = await storedApps();
    released.resolve();
    await consent;
    await registration;
    return { answer, appsMeanwhile };
  }

  beforeEach(async () => {
    await storeApps({
      "in flight": { createdAt: DAYS_AGO_60 },
      unused: {},
    });
  });

  it("survives with its app when its transaction is still open, and the registration does not wait", async () => {
    const seen = await registerWhileConsentIsOpen("commit");

    expect(seen).toEqual({
      answer: 201,
      appsMeanwhile: expect.arrayContaining(["in flight"]),
    });
    expect(seen).not.toEqual(
      expect.objectContaining({
        appsMeanwhile: expect.arrayContaining(["unused"]),
      }),
    );
    expect(await prisma.oauthConsent.count()).toBe(1);
    await registeredClientId();
    expect(await storedApps()).toContain("in flight");
    expect(await prisma.oauthConsent.count()).toBe(1);
  });

  it("leaves its app to the next registration when it was rolled back", async () => {
    await registerWhileConsentIsOpen("roll back");
    expect(await storedApps()).toContain("in flight");

    await registeredClientId();

    expect(await storedApps()).not.toContain("in flight");
  });

  it("is either stored with its app or refused, whenever it comes", async () => {
    let reachedSteps = 0;
    for (let step = 1; step <= MOST_STEPS; step += 1) {
      const clientId = `step ${step}`;
      await storeApps({ [clientId]: {} });
      let isAccepted = false;

      const { reached } = await changeBeforeStep(
        step,
        () => register(),
        () =>
          prisma.oauthConsent.create({ data: consentRow(clientId) }).then(
            () => {
              isAccepted = true;
            },
            () => undefined,
          ),
      );
      if (!reached) {
        break;
      }
      reachedSteps += 1;

      const found = {
        isAccepted,
        consents: await prisma.oauthConsent.count({ where: { clientId } }),
        apps: await prisma.oauthClient.count({ where: { clientId } }),
      };
      expect([
        { isAccepted: true, consents: 1, apps: 1 },
        { isAccepted: false, consents: 0, apps: 0 },
      ]).toContainEqual(found);
    }

    expect(reachedSteps).toBeGreaterThanOrEqual(2);
  });

  // WHY: a consent can be committed after a statement chose its apps and before it locked them. The
  // insert here skips the foreign key and its lock, so it is there before each later statement.
  it("survives with its app when it is stored just before any statement of the cleanup", async () => {
    let reachedSteps = 0;
    for (let step = 1; step <= MOST_STEPS; step += 1) {
      const clientId = `step ${step}`;
      await storeApps({ [clientId]: {} });

      const { reached } = await changeBeforeStep(
        step,
        () => register(),
        () =>
          prisma.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(
              "SET LOCAL session_replication_role = replica",
            );
            await tx.oauthConsent.create({ data: consentRow(clientId) });
          }),
      );
      if (!reached) {
        break;
      }
      reachedSteps += 1;

      expect({
        step,
        consents: await prisma.oauthConsent.count({ where: { clientId } }),
        apps: await prisma.oauthClient.count({ where: { clientId } }),
      }).toEqual({ step, consents: 1, apps: 1 });
    }

    expect(reachedSteps).toBeGreaterThanOrEqual(2);
  });
});

describe("an app whose connection ended", () => {
  async function connectedSince(time: Date): Promise<string> {
    vi.setSystemTime(time);
    const clientId = await registeredClientId();
    await connectApp(await signedIn(ANNA), clientId, world.alfaId);
    return clientId;
  }

  async function disconnect(clientId: string) {
    const anna = await signedIn(ANNA);
    await actIn(anna, world.alfaId);
    return disconnectWith(anna, { clientId });
  }

  it("is kept for 30 days after the disconnect and deleted later", async () => {
    const clientId = await connectedSince(DAYS_AGO_31);
    vi.setSystemTime(YESTERDAY);
    expect(await disconnect(clientId)).toMatchObject({ success: true });

    vi.setSystemTime(NOW);
    await registeredClientId();
    expect(await storedApps()).toContain(clientId);

    vi.setSystemTime(YESTERDAY_AND_30_DAYS);
    await registeredClientId();
    expect(await storedApps()).toContain(clientId);

    vi.setSystemTime(YESTERDAY_AND_31_DAYS);
    await registeredClientId();
    expect(await storedApps()).not.toContain(clientId);
  });

  it("can be connected again with its old client id", async () => {
    const clientId = await connectedSince(DAYS_AGO_31);
    vi.setSystemTime(YESTERDAY);
    await disconnect(clientId);
    vi.setSystemTime(NOW);
    await registeredClientId();

    const tokens = await connectApp(
      await signedIn(ANNA),
      clientId,
      world.alfaId,
    );

    expect(tokens.access_token.split(".")).toHaveLength(3);
  });

  it("31 days ago is deleted", async () => {
    const clientId = await connectedSince(DAYS_AGO_31);
    expect(await disconnect(clientId)).toMatchObject({ success: true });

    vi.setSystemTime(NOW);
    const added = await registeredClientId();

    expect(await storedApps()).toEqual([added]);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "its member was removed",
      () =>
        emitEvent(
          { organizationId: world.alfaId, actorUserId: world.annaId },
          "organizations.member-removed",
          { memberId: "member-1", userId: world.basiaId, role: "member" },
        ),
    ],
    [
      "the password of its user was changed",
      () =>
        emitEvent(
          { organizationId: null, actorUserId: world.basiaId },
          "account.password-changed",
          {
            userId: world.basiaId,
            method: "reset",
            otherSessionsRevoked: true,
          },
        ),
    ],
  ])("yesterday is kept when %s, and no other app is", async (_label, end) => {
    await storeApps({ connected: {}, unused: {} });
    await storeConsent(consentOf("connected"));
    vi.setSystemTime(YESTERDAY);
    await end();
    expect(await prisma.oauthConsent.count()).toBe(0);

    vi.setSystemTime(NOW);
    const added = await registeredClientId();

    expect(await storedApps()).toEqual([added, "connected"].sort());
  });

  it("does not count a disconnect of an app that was not connected", async () => {
    await storeApps({ unused: {} });
    vi.setSystemTime(YESTERDAY);
    expect(await disconnect("unused")).toMatchObject({
      success: false,
      code: "mcp.not-connected",
    });

    vi.setSystemTime(NOW);
    const added = await registeredClientId();

    expect(await storedApps()).toEqual([added]);
  });
});
