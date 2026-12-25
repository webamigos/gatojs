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

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { actIn, connectApp, disconnectWith } from "./connected-app-fixture";
import {
  addressFor,
  ANNA,
  queryOf,
  seedWorld,
  signedIn,
  storedSelections,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  allowUpdatesOfApps,
  failUpdatesOfApps,
} from "./delete-triggers-fixture";
import { registeredClientId, rowsOf } from "./oauth-flow-fixture";
import { chooseWith } from "./server-request-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const DAYS_AGO_31 = new Date("2026-12-15T10:00:00.000Z");
const APP_NAME = "Private app of Zofia";

let world: World;
let clientId: string;
let otherClientId: string;
let anna: Visitor;
let logs: LogCapture | undefined;

async function lastUses(): Promise<Record<string, string | undefined>> {
  const rows = await prisma.oauthClient.findMany({
    select: { clientId: true, updatedAt: true },
  });
  return Object.fromEntries(
    rows.map((row) => [row.clientId, row.updatedAt?.toISOString()]),
  );
}

async function pick(organizationId: string) {
  const oauthQuery = queryOf(await addressFor(anna, clientId));
  return chooseWith(anna, { oauthQuery, organizationId });
}

function ageEveryApp() {
  return prisma.oauthClient.updateMany({
    data: { createdAt: DAYS_AGO_31, updatedAt: DAYS_AGO_31 },
  });
}

function expectOneWarningWithoutPersonalData(): void {
  const lines = (logs?.records ?? []).filter(({ message }) =>
    message.startsWith("[MCP]"),
  );
  expect(lines.map(({ level }) => level)).toEqual(["warn"]);
  const written = inspect(logs?.records, { depth: 20 });
  expect(written).not.toMatch(/cannot update|Zofia|client\.example/);
  expect(written).not.toContain(ANNA);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await allowUpdatesOfApps();
  world = await seedWorld();
  clientId = await registeredClientId({ client_name: APP_NAME });
  otherClientId = await registeredClientId();
  anna = await signedIn(ANNA);
});

afterEach(async () => {
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
  await allowUpdatesOfApps();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("picking an organization for an app last used 31 days ago", () => {
  beforeEach(async () => {
    await ageEveryApp();
  });

  it("makes now its last use, and leaves another app as it was", async () => {
    expect(await pick(world.alfaId)).toMatchObject({ success: true });

    expect(await lastUses()).toEqual({
      [clientId]: "2027-01-15T10:00:00.000Z",
      [otherClientId]: "2026-12-15T10:00:00.000Z",
    });
  });

  it("keeps it through a registration right after the pick", async () => {
    await pick(world.alfaId);

    const added = await registeredClientId();

    expect(Object.keys(await lastUses()).sort()).toEqual(
      [clientId, added].sort(),
    );
  });

  it("is no use of it when the pick is refused", async () => {
    expect(await pick(world.gammaId)).toMatchObject({
      success: false,
      code: "mcp.connect-not-allowed",
    });

    expect(await lastUses()).toEqual({
      [clientId]: "2026-12-15T10:00:00.000Z",
      [otherClientId]: "2026-12-15T10:00:00.000Z",
    });
  });
});

describe("a last use that cannot be noted", () => {
  it("does not stop the pick and leaves one warning", async () => {
    await failUpdatesOfApps();
    logs = captureLogs();

    expect(await pick(world.alfaId)).toMatchObject({ success: true });

    expect(await storedSelections()).toEqual([
      expect.objectContaining({ clientId, organizationId: world.alfaId }),
    ]);
    expectOneWarningWithoutPersonalData();
  });

  it("does not stop a disconnect and leaves one warning", async () => {
    await connectApp(anna, clientId, world.alfaId);
    await actIn(anna, world.alfaId);
    expect(await rowsOf("oauthRefreshToken")).toHaveLength(1);
    await failUpdatesOfApps();
    logs = captureLogs();

    expect(await disconnectWith(anna, { clientId })).toMatchObject({
      success: true,
    });

    expect(await rowsOf("oauthConsent")).toEqual([]);
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
    expectOneWarningWithoutPersonalData();
  });
});
