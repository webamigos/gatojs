import { randomUUID } from "node:crypto";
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
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("./grant-race-fixture")).withWatchedSteps(
    await importOriginal(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import { connectApp } from "./connected-app-fixture";
import {
  addressFor,
  allow,
  ANNA,
  continued,
  queryOf,
  removeMember,
  seedWorld,
  signedIn,
  storedSelections,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  allowDeletes,
  failDeletesFrom,
  slowDownDeletesFrom,
} from "./delete-triggers-fixture";
import { changeBeforeStep } from "./grant-race-fixture";
import {
  refresh,
  registeredClientId,
  rowsOf,
  storedCodes,
} from "./oauth-flow-fixture";
import { chooseWith } from "./server-request-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const HOURS_AGO_23_59 = new Date("2027-01-14T10:01:00.000Z");
const HOURS_AGO_24 = new Date("2027-01-14T10:00:00.000Z");
const JUST_OVER_24_HOURS_AGO = new Date("2027-01-14T09:59:59.999Z");
const DAYS_AGO_3 = new Date("2027-01-12T10:00:00.000Z");
const HOURS_LATER_25 = new Date("2027-01-16T11:00:00.000Z");
const MOST_STEPS = 40;

let world: World;
let clientId: string;
let anna: Visitor;
let logs: LogCapture | undefined;

interface OldPick {
  id?: string;
  label: string;
  createdAt: Date;
}

async function storeInOrder(picks: OldPick[]): Promise<void> {
  await withoutTenantScope("test: picks of another person", () =>
    prisma.mcpConnectSelection.createMany({
      data: picks.map(({ label, ...pick }) => ({
        ...pick,
        sessionId: randomUUID(),
        clientId: label,
        userId: world.basiaId,
        organizationId: world.betaId,
      })),
    }),
  );
}

function storeOldPicks(picks: Record<string, Date>): Promise<void> {
  return storeInOrder(
    Object.entries(picks).map(([label, createdAt]) => ({ label, createdAt })),
  );
}

async function picks(): Promise<string[]> {
  return (await storedSelections())
    .map((row) => (row.clientId === clientId ? "new pick" : row.clientId))
    .sort();
}

async function pick(organizationId = world.alfaId) {
  const oauthQuery = queryOf(await addressFor(anna, clientId));
  return chooseWith(anna, { oauthQuery, organizationId });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await allowDeletes();
  world = await seedWorld();
  clientId = await registeredClientId();
  anna = await signedIn(ANNA);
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

describe("picking an organization", () => {
  it("deletes the picks of anybody that are older than 24 hours, and no younger one", async () => {
    await storeOldPicks({
      "3 days": DAYS_AGO_3,
      "a millisecond over 24 hours": JUST_OVER_24_HOURS_AGO,
      "24 hours": HOURS_AGO_24,
      "23 hours 59 minutes": HOURS_AGO_23_59,
    });

    expect(await pick()).toMatchObject({ success: true });

    expect(await picks()).toEqual([
      "23 hours 59 minutes",
      "24 hours",
      "new pick",
    ]);
  });

  it("deletes the 100 oldest of 101 old picks, and the next one deletes the last", async () => {
    const first = new Date("2027-01-10T10:00:00.000Z").getTime();
    await storeOldPicks(
      Object.fromEntries(
        Array.from({ length: 101 }, (_pick, index) => [
          `old ${String(index + 1).padStart(3, "0")}`,
          new Date(first + index * 60_000),
        ]),
      ),
    );

    await pick();
    expect(await picks()).toEqual(["new pick", "old 101"]);

    await pick();
    expect(await picks()).toEqual(["new pick"]);
  });

  it("keeps the newest of 101 old picks, also when it was stored first and has the lowest id", async () => {
    await storeInOrder([
      {
        id: "0190a000-0000-7000-8000-000000000001",
        label: "newest",
        createdAt: JUST_OVER_24_HOURS_AGO,
      },
      ...Array.from({ length: 100 }, (_pick, index) => ({
        id: `0190a000-0000-7000-8000-000000000${index + 100}`,
        label: `older ${index + 1}`,
        createdAt: DAYS_AGO_3,
      })),
    ]);

    await pick();

    expect(await picks()).toEqual(["new pick", "newest"]);
  });

  it("keeps the one with the highest id of 101 old picks of the same time", async () => {
    await storeInOrder([
      {
        id: "0190a000-0000-7000-8000-000000000999",
        label: "highest id",
        createdAt: DAYS_AGO_3,
      },
      ...Array.from({ length: 100 }, (_pick, index) => ({
        id: `0190a000-0000-7000-8000-000000000${index + 100}`,
        label: `lower id ${index + 1}`,
        createdAt: DAYS_AGO_3,
      })),
    ]);

    await pick();

    expect(await picks()).toEqual(["highest id", "new pick"]);
  });

  it("answers only after the old picks are gone", async () => {
    await storeOldPicks({ old: DAYS_AGO_3 });
    await slowDownDeletesFrom("mcp_connect_selections");

    await pick();

    expect(await picks()).toEqual(["new pick"]);
  });

  it("that is refused deletes nothing", async () => {
    await storeOldPicks({ old: DAYS_AGO_3 });

    expect(await pick(world.gammaId)).toMatchObject({
      success: false,
      code: "mcp.connect-not-allowed",
    });

    expect(await picks()).toEqual(["old"]);
  });

  it("works when the old picks cannot be deleted, and leaves one warning without personal data", async () => {
    await storeOldPicks({ old: DAYS_AGO_3 });
    await failDeletesFrom("mcp_connect_selections");
    logs = captureLogs();

    expect(await pick()).toMatchObject({ success: true });

    expect(await picks()).toEqual(["new pick", "old"]);
    const lines = logs.records.filter(({ message }) =>
      message.startsWith("[MCP]"),
    );
    expect(lines.map(({ level }) => level)).toEqual(["warn"]);
    const written = inspect(logs.records, { depth: 20 });
    expect(written).not.toContain("cannot delete");
    expect(written).not.toContain(world.basiaId);
  });

  it("leaves an old pick that its person renews at the same moment", async () => {
    const sessionId = randomUUID();
    const row = {
      sessionId,
      clientId: "renewed",
      userId: world.basiaId,
      organizationId: world.betaId,
    };
    const store = (createdAt: Date) =>
      withoutTenantScope("test: a pick of another person", () =>
        prisma.mcpConnectSelection.upsert({
          where: { sessionId_clientId: { sessionId, clientId: "renewed" } },
          create: { ...row, createdAt },
          update: { createdAt },
        }),
      );
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    const input = { oauthQuery, organizationId: world.alfaId };
    let reachedSteps = 0;

    for (let step = 1; step <= MOST_STEPS; step += 1) {
      await store(DAYS_AGO_3);
      const { reached } = await changeBeforeStep(
        step,
        () => chooseWith(anna, input),
        () => store(NOW),
      );
      if (!reached) {
        break;
      }
      reachedSteps += 1;
      expect({ step, picks: await picks() }).toEqual({
        step,
        picks: ["new pick", "renewed"],
      });
    }

    expect(reachedSteps).toBeGreaterThanOrEqual(2);
  });
});

describe("a deleted pick", () => {
  async function deleteThePickOfAnna(): Promise<void> {
    vi.setSystemTime(HOURS_LATER_25);
    await prisma.member.create({
      data: {
        organizationId: world.betaId,
        userId: world.basiaId,
        role: "member",
      },
    });
    const basia = await signedIn("basia@example.com");
    const otherClient = await registeredClientId();
    const oauthQuery = queryOf(await addressFor(basia, otherClient));
    expect(
      await chooseWith(basia, { oauthQuery, organizationId: world.betaId }),
    ).toMatchObject({ success: true });
    expect((await storedSelections()).map(({ userId }) => userId)).toEqual([
      world.basiaId,
    ]);
  }

  it("is not needed to refresh a connection of the picked organization", async () => {
    const connected = await connectApp(anna, clientId, world.betaId);
    await deleteThePickOfAnna();

    const response = await refresh(clientId, connected.refresh_token);

    expect(response.status).toBe(200);
    const organizations = (await rowsOf("oauthRefreshToken")).map(
      ({ referenceId }) => referenceId,
    );
    expect(organizations).toEqual([world.betaId, world.betaId]);
  });

  it("does not let an old consent link connect the organization that is left", async () => {
    const oauthQuery = queryOf(await addressFor(anna, clientId));
    await chooseWith(anna, { oauthQuery, organizationId: world.betaId });
    const consentQuery = queryOf(await continued(anna, oauthQuery));
    await deleteThePickOfAnna();
    await removeMember(world.betaId, world.annaId);

    const response = await allow(anna, consentQuery, world.alfaId);

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(await storedCodes()).toBe(0);
  });
});
