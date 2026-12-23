import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  const { events } = await import("@/features/api-keys/events");
  return queuedProbeRegistry({
    module: "api-keys",
    declared: events,
    subscribedTo: [],
    subjectField: "apiKeyId",
  });
});
vi.mock("@/modules.generated", () => ({
  modules: [{ key: "api-keys", apiScopes: [{ key: "organization:read" }] }],
}));
vi.mock("../api-key-pepper", () => ({
  apiKeyPepper: () => "integration-pepper-".padEnd(48, "x"),
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createApiKeysIntlMock } =
    await import("../commands/__tests__/api-keys-intl-fixture");
  return createApiKeysIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { createApiKeyCommand } from "../commands/api-key-commands";

const INPUT = {
  name: "CRM",
  scopes: ["organization:read"],
  expiresInDays: null,
};

let orgA: { id: string };
let orgB: { id: string };

async function seedActiveKeys(organizationId: string, count: number) {
  await prisma.apiKey.createMany({
    data: Array.from({ length: count }, (_, index) => ({
      organizationId,
      name: `Seeded ${index}`,
      displayPrefix: "pfx",
      hashedKey: `hash-${organizationId}-${index}`,
      scopes: ["organization:read"],
    })),
  });
}

function keysOf(organizationId: string): Promise<number> {
  return prisma.apiKey.count({ where: { organizationId } });
}

function createInA() {
  return runInRequestOrganization({ organizationId: orgA.id }, () =>
    createApiKeyCommand(INPUT),
  );
}

beforeEach(async () => {
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  const session = await createSession({
    userId: alice.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: alice.id, role: "user" },
    session: { id: session.id, activeOrganizationId: orgA.id },
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("createApiKeyCommand inside the request scope of A", () => {
  it("creates a key of A, and 10 active keys of B do not count", async () => {
    await seedActiveKeys(orgB.id, 10);

    const result = await createInA();

    expect(result).toEqual({
      success: true,
      data: { id: expect.any(String), plaintext: expect.any(String) },
    });
    expect(await keysOf(orgA.id)).toBe(1);
    expect(await keysOf(orgB.id)).toBe(10);
  });

  it("creates the tenth key of A and refuses the eleventh", async () => {
    await seedActiveKeys(orgA.id, 9);

    expect(await createInA()).toMatchObject({ success: true });
    expect(await createInA()).toMatchObject({
      success: false,
      code: "api-keys.limit-reached",
    });

    expect(await keysOf(orgA.id)).toBe(10);
  });
});
