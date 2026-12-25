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

// WHY: outside production the logger prints to the console too, and this file looks for all other output.
const { printed } = vi.hoisted(() => {
  process.env.LOG_FORMAT = "none";
  const printed: unknown[][] = [];
  for (const method of [
    "log",
    "info",
    "warn",
    "error",
    "debug",
    "trace",
  ] as const) {
    console[method] = (...sent: unknown[]) => {
      printed.push([method, ...sent]);
    };
  }
  return { printed };
});
vi.mock("@/gato.config", async () => {
  const { modulesOfTheTestTools } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: modulesOfTheTestTools(),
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
import { GENERATIONS, sendRpc } from "./mcp-client-fixture";
import { callMcp, seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { report, resetTools } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";

let token: string;
let logs: LogCapture;

beforeEach(async () => {
  resetTools();
  const world = await seedWorldOfTheEndpoint();
  const holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  token = await tokenFor(holder);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the console of the server", () => {
  it("stays empty from the first load of the endpoint through good, refused and failed calls", async () => {
    const statuses: number[] = [];
    for (const generation of GENERATIONS) {
      for (const [method, params] of [
        ["tools/list", {}],
        ["tools/call", { name: "mcp_whoami" }],
        ["tools/call", { name: "nope" }],
        ["tools/call", { name: "account_list", arguments: { limit: 101 } }],
        ["no-such/method", {}],
      ] as const) {
        const response = await sendRpc(generation, method, params, { token });
        await response.text();
        statuses.push(response.status);
      }
    }
    report.run = () => {
      throw new Error("internal-detail");
    };
    await (
      await sendRpc(
        "2026-07-28",
        "tools/call",
        { name: "account_report" },
        { token },
      )
    ).text();

    expect(statuses).toEqual([
      200, 200, 200, 200, 404, 200, 200, 200, 200, 200,
    ]);
    expect(printed).toEqual([]);
  });

  it("stays empty when the SDK refuses a request, and the logger has the message without the value", async () => {
    const response = await callMcp({
      token,
      headers: { "mcp-name": "tajna-nazwa", "x-correlation-id": CID },
    });

    expect(response.status).toBe(400);
    const warnings = logs.records.filter(({ level }) => level === "warn");
    expect(warnings).toHaveLength(1);
    expect(inspect(warnings, { depth: 20 })).toContain(CID);
    expect(inspect(logs.records, { depth: 20 })).not.toContain("tajna-nazwa");
    expect(printed).toEqual([]);
  });
});

describe("an answer to a new client", () => {
  it("is one JSON document and not a stream", async () => {
    const response = await sendRpc(
      "2026-07-28",
      "tools/call",
      { name: "account_list" },
      { token },
    );

    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
  });
});
