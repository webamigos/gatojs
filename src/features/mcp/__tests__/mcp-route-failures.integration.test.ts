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
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } = await import("./mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("./failing-database-fixture")).withFailures(
    await importOriginal(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { failingDatabase } from "./failing-database-fixture";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  CHALLENGE_WITHOUT_TOKEN,
  expectUnauthorized,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { createProofKey, tokenFor, type Holder } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";

let holder: Holder;
let logs: LogCapture;

async function expectInternalError(response: Response): Promise<void> {
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "internal" });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("x-correlation-id")).toBe(CID);
  expect(response.headers.has("www-authenticate")).toBe(false);
  expect(seenCalls).toEqual([]);
  const errors = logs.records.filter(({ level }) => level === "error");
  expect(errors).toHaveLength(1);
  expect(inspect(errors, { depth: 10 })).toContain(CID);
}

beforeEach(async () => {
  const world = await seedWorldOfTheEndpoint();
  holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  logs = captureLogs();
});

afterEach(() => {
  failingDatabase.model = null;
  delete failingDatabase.code;
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a call while the database fails", () => {
  it.each(["Member", "OauthConsent"])(
    "is not let through when %s cannot be read",
    async (model) => {
      const token = await tokenFor(holder);
      failingDatabase.model = model;

      await expectInternalError(
        await callMcp({ token, headers: { "x-correlation-id": CID } }),
      );
    },
  );

  it.each([undefined, "P1001"])(
    "is not let through when a used proof cannot be stored and the error has the code %s",
    async (code) => {
      failingDatabase.code = code;
      const key = createProofKey();
      const token = await tokenFor(holder, { cnf: { jkt: key.thumbprint } });
      failingDatabase.model = "Verification";

      await expectInternalError(
        await callMcp({
          headers: {
            authorization: `DPoP ${token}`,
            dpop: key.proof(token),
            "x-correlation-id": CID,
          },
        }),
      );
    },
  );
});

describe("the log of the calls", () => {
  it("never holds a token, whether the call is answered, refused or fails", async () => {
    const good = await tokenFor(holder);
    const withoutGrant = await tokenFor({ ...holder, clientId: "another" });
    const expired = await tokenFor(holder, { exp: 1_700_000_000 });

    const statuses = [
      (await callMcp({ token: good })).status,
      (await callMcp({ token: withoutGrant })).status,
      (await callMcp({ token: expired })).status,
    ];
    failingDatabase.model = "Member";
    statuses.push((await callMcp({ token: good })).status);

    expect(statuses).toEqual([200, 403, 401, 500]);
    const written = inspect(logs.records, {
      depth: 20,
      maxStringLength: null,
    });
    expect(written).toContain("error");
    for (const token of [good, withoutGrant, expired]) {
      expect(written).not.toContain(token.slice(-20));
    }
  });
});

describe("a call without a token in a development environment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gets 401 whatever the environment says", async () => {
    for (const [name, value] of [
      ["NODE_ENV", "development"],
      ["TARGET_ENV", "local"],
      ["MCP_ALLOWED_ORIGINS", "http://localhost:3000"],
      ["MCP_RATE_LIMIT_PER_MINUTE", "100000"],
      ["MCP_SKIP_AUTH", "true"],
      ["MCP_DISABLE_AUTH", "true"],
      ["MCP_DEV_USER_ID", holder.userId],
      ["MCP_DEV_ORGANIZATION_ID", holder.organizationId],
    ] as const) {
      vi.stubEnv(name, value);
    }
    vi.resetModules();

    await expectUnauthorized(await callMcp(), CHALLENGE_WITHOUT_TOKEN);
    expect(seenCalls).toEqual([]);
  });
});
