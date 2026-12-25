import { createHmac } from "node:crypto";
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
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      jobs: { enabled: false },
      webhooks: { enabled: false },
    },
  },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } =
    await import("@/features/mcp/__tests__/mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});

import { GET as readOrganization } from "@/app/api/v1/organization/route";
import type { World } from "@/features/mcp/__tests__/consent-world-fixture";
import {
  callMcp,
  seedWorldOfTheEndpoint,
} from "@/features/mcp/__tests__/mcp-route-fixture";
import { tokenFor } from "@/features/mcp/__tests__/mcp-token-fixture";
import {
  registeredClientId,
  storeConsent,
} from "@/features/mcp/__tests__/oauth-flow-fixture";
import { prisma } from "@/shared/lib/prisma";

const API_KEY = "gato_project_live_mcpLimitsOrgA0001";

let world: World;
let token: string;

async function statusesOf(
  count: number,
  options: Parameters<typeof callMcp>[0],
): Promise<number[]> {
  const statuses: number[] = [];
  for (let call = 0; call < count; call += 1) {
    statuses.push((await callMcp(options)).status);
  }
  return statuses;
}

async function callWithApiKey(address: string, key = API_KEY) {
  const response = await readOrganization(
    new Request("http://localhost:3000/api/v1/organization", {
      headers: { authorization: `Bearer ${key}`, "x-forwarded-for": address },
    }),
  );
  return response.status;
}

async function seedApiKey(): Promise<void> {
  await prisma.apiKey.create({
    data: {
      organizationId: world.alfaId,
      name: "Key",
      displayPrefix: API_KEY.slice(0, 24),
      hashedKey: createHmac("sha256", process.env.API_KEY_PEPPER ?? "")
        .update(API_KEY)
        .digest("hex"),
      scopes: ["organization:read"],
    },
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  world = await seedWorldOfTheEndpoint();
  const basia = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(basia);
  token = await tokenFor(basia);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the limit of calls without a valid token from one address", () => {
  it("does not stop an API key from there", async () => {
    await seedApiKey();
    const address = "198.51.100.22";
    await statusesOf(61, { address });

    expect((await callMcp({ address })).status).toBe(429);
    expect(await callWithApiKey(address)).toBe(200);
  });

  it("does not count the failed calls of API keys", async () => {
    const address = "198.51.100.23";
    for (let call = 0; call < 61; call += 1) {
      await callWithApiKey(address, "wrong");
    }
    expect(await callWithApiKey(address, "wrong")).toBe(429);

    expect((await callMcp({ address })).status).toBe(401);
    expect((await callMcp({ address, token })).status).toBe(200);
  });
});
