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
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { withFailures } = await import("./failing-database-fixture");
  const { withWatchedSteps } = await import("./grant-race-fixture");
  return withWatchedSteps(
    withFailures(await importOriginal()) as unknown as Parameters<
      typeof withWatchedSteps
    >[0],
  );
});

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { pause } from "@/test/integration/pause";
import { addMember, type World } from "./consent-world-fixture";
import { failingDatabase } from "./failing-database-fixture";
import { changeBeforeStep } from "./grant-race-fixture";
import {
  nameOf,
  nameIds,
  storedActivities,
  type Grant,
} from "./grants-fixture";
import { toolAnswer } from "./mcp-client-fixture";
import {
  callMcp,
  expectForbidden,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const SECONDS_LATER_59 = new Date("2027-01-15T10:00:59.000Z");
const SECONDS_LATER_61 = new Date("2027-01-15T10:01:01.000Z");
const MOST_STEPS = 12;

let world: World;
let clientId: string;
let basia: Grant;
let logs: LogCapture | undefined;

async function callAs(grant: Grant): Promise<void> {
  const answer = await toolAnswer(await tokenFor(grant), "mcp_whoami");
  expect(answer.isError).not.toBe(true);
}

async function uses(): Promise<Record<string, string>> {
  const rows = await storedActivities();
  return Object.fromEntries(
    rows.map(({ userId, organizationId, lastUsedAt }) => [
      `${nameOf(userId)} ${nameOf(organizationId)}`,
      lastUsedAt.toISOString(),
    ]),
  );
}

// WHY: a token older than its consent is refused, so the clock stops before the consent is stored.
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  world = await seedWorldOfTheEndpoint();
  await addMember(world.betaId, world.basiaId, "member");
  nameIds({
    Anna: world.annaId,
    Basia: world.basiaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
  });
  clientId = await registeredClientId();
  basia = { userId: world.basiaId, clientId, organizationId: world.alfaId };
  await storeConsent(basia);
});

afterEach(() => {
  failingDatabase.model = null;
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the last use of a connected app", () => {
  it("is the time of the first call of a minute, and moves after it", async () => {
    await callAs(basia);
    await vi.waitFor(async () =>
      expect(await uses()).toEqual({
        "Basia Alfa": "2027-01-15T10:00:00.000Z",
      }),
    );

    vi.setSystemTime(SECONDS_LATER_59);
    await callAs(basia);
    await pause(100);
    expect(await uses()).toEqual({ "Basia Alfa": "2027-01-15T10:00:00.000Z" });

    vi.setSystemTime(SECONDS_LATER_61);
    await callAs(basia);
    await vi.waitFor(async () =>
      expect(await uses()).toEqual({
        "Basia Alfa": "2027-01-15T10:01:01.000Z",
      }),
    );
  });

  it("belongs to one user in one organization", async () => {
    const anna = { ...basia, userId: world.annaId };
    const inBeta = { ...basia, organizationId: world.betaId };
    await storeConsent(anna);
    await storeConsent(inBeta);
    await callAs(basia);
    vi.setSystemTime(SECONDS_LATER_59);
    await callAs(anna);
    vi.setSystemTime(SECONDS_LATER_61);
    await callAs(inBeta);

    await vi.waitFor(async () =>
      expect(await uses()).toEqual({
        "Basia Alfa": "2027-01-15T10:00:00.000Z",
        "Anna Alfa": "2027-01-15T10:00:59.000Z",
        "Basia Beta": "2027-01-15T10:01:01.000Z",
      }),
    );
  });

  it("does not come from a call that was refused", async () => {
    const withoutGrant = { ...basia, organizationId: world.betaId };
    const suspended = { ...basia, userId: world.annaId };
    await storeConsent(suspended);
    await prisma.user.update({
      where: { id: world.annaId },
      data: { banned: true },
    });

    await expectForbidden(
      await callMcp({ token: await tokenFor(withoutGrant) }),
    );
    await expectForbidden(await callMcp({ token: await tokenFor(suspended) }));
    await callAs(basia);

    await vi.waitFor(async () =>
      expect(Object.keys(await uses())).toContain("Basia Alfa"),
    );
    await pause(100);
    expect(Object.keys(await uses())).toEqual(["Basia Alfa"]);
  });

  it("changes nothing in the answer when it cannot be stored, and the failure is logged", async () => {
    logs = captureLogs();
    failingDatabase.model = "McpGrantActivity";

    const answer = await toolAnswer(await tokenFor(basia), "mcp_whoami");

    expect(answer.isError).not.toBe(true);
    expect(answer.structuredContent).toMatchObject({
      organization: { id: world.alfaId },
    });
    await vi.waitFor(() =>
      expect(
        logs?.records.filter(({ level }) => level === "error"),
      ).toHaveLength(1),
    );
  });
});

describe("a call that is still writing its use while the app is disconnected", () => {
  it("leaves no use behind, whenever the disconnect happens", async () => {
    const { deleteGrants } =
      await import("@/features/mcp/services/delete-grants");
    const { recordGrantUse } =
      await import("@/features/mcp/services/grant-activity");
    const reachedSteps: number[] = [];

    for (let step = 1; step <= MOST_STEPS; step += 1) {
      const grant = { ...basia, clientId: await registeredClientId() };
      const connection = { ...grant, scopes: ["mcp:read"] };
      await storeConsent(grant);
      const { reached } = await changeBeforeStep(
        step,
        () =>
          recordGrantUse(connection as Parameters<typeof recordGrantUse>[0]),
        () => deleteGrants(grant),
      );
      if (!reached) {
        break;
      }
      reachedSteps.push(step);
      await pause(50);
      expect(
        (await storedActivities()).filter(
          (row) => row.clientId === grant.clientId,
        ),
      ).toEqual([]);
    }

    expect(reachedSteps[0]).toBe(1);
    expect(reachedSteps.length).toBeLessThan(MOST_STEPS);
  });
});
