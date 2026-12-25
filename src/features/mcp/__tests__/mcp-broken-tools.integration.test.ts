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
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { World } from "./consent-world-fixture";
import { brokenToolRuns, declareBrokenTools } from "./mcp-broken-tools-fixture";
import { storedCalls } from "./mcp-call-log-fixture";
import {
  callTool,
  GENERATIONS,
  listedNames,
  toolAnswer,
} from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const BROKEN_TOOLS = [
  ["organizations.date-output", "organizations_date-output"],
  ["organizations.date-input", "organizations_date-input"],
  ["organizations.list-output", "organizations_list-output"],
  ["organizations.foreign-permission", "organizations_foreign-permission"],
  ["organizations.no-permission", "organizations_no-permission"],
  ["organizations.credential", "organizations_credential"],
  ["organizations.twin", "organizations_twin"],
  ["dashboard.stolen", "dashboard_stolen"],
  ["dashboard.list", "dashboard_list"],
] as const;

let world: World;
let token: string;
let logs: LogCapture;

beforeEach(async () => {
  declareBrokenTools();
  world = await seedWorldOfTheEndpoint();
  const anna = {
    userId: world.annaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(anna);
  token = await tokenFor(anna);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project with tools that break the rules", () => {
  it.each(GENERATIONS)(
    "still lists and runs its other tools for a client of %s",
    async (generation) => {
      expect(await listedNames(token, generation)).toEqual([
        "mcp_whoami",
        "organizations_list",
        "organizations_own-permission",
      ]);
      const answer = await toolAnswer(
        token,
        "organizations_list",
        {},
        { generation },
      );
      expect(answer.structuredContent).toEqual({});
      expect(brokenToolRuns).toEqual(["organizations.list"]);
    },
  );

  it.each(BROKEN_TOOLS)(
    "does not run %s and answers as if %s did not exist",
    async (_key, name) => {
      const { error } = await callTool(token, name);

      expect(error).toEqual({
        code: -32602,
        message: `Tool ${name} not found`,
      });
      expect(brokenToolRuns).toEqual([]);
    },
  );

  it("keeps the attempt to call one in the call log as denied", async () => {
    await callTool(token, "organizations_date-output");

    expect(await storedCalls()).toMatchObject([
      { operation: "organizations.date-output", outcome: "denied", count: 1 },
    ]);
  });

  it("names each of them in one error of the log of a call", async () => {
    await listedNames(token);

    const errors = logs.records.filter(({ level }) => level === "error");
    expect(errors).toHaveLength(1);
    const written = inspect(errors, { depth: 20, maxArrayLength: null });
    for (const [key] of BROKEN_TOOLS.slice(0, 8)) {
      expect(written).toContain(key);
    }
    expect(written).toContain(
      "module dashboard declares its tools as module organizations",
    );
    expect(written).not.toContain("organizations.own-permission");
  });
});
