import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession, mockTrackAudit } = vi.hoisted(() => ({
  mockTrackAudit: vi.fn(),
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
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
    subscribedTo: ["api-keys.created", "api-keys.revoked", "api-keys.deleted"],
    subjectField: "apiKeyId",
  });
});
vi.mock("@/modules.generated", () => ({
  modules: [{ key: "api-keys", apiScopes: [{ key: "organization:read" }] }],
}));
vi.mock("../api-key-pepper", () => ({
  apiKeyPepper: () => "integration-pepper-".padEnd(48, "x"),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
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
import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  createApiKeyCommand,
  deleteApiKeyCommand,
  revokeApiKeyCommand,
} from "../commands/api-key-commands";

const INPUT = {
  name: "CRM",
  scopes: ["organization:read"],
  expiresInDays: null,
};

interface World {
  alice: { id: string };
  bob: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function signInAs(
  user: { id: string },
  organization: { id: string },
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role: "user" },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

async function seedKey(organizationId: string): Promise<{ id: string }> {
  return prisma.apiKey.create({
    data: {
      organizationId,
      name: "Seeded",
      displayPrefix: `pfx_${organizationId}`,
      hashedKey: `hash-${organizationId}`,
      scopes: ["organization:read"],
    },
    select: { id: true },
  });
}

async function keysOf(organizationId: string) {
  return prisma.apiKey.findMany({
    where: { organizationId },
    select: { id: true, revokedAt: true },
  });
}

async function seedWorld(): Promise<World> {
  const alice = await createUser({ email: "alice@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  return { alice, bob, orgA, orgB };
}

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  queuedProbe.reset();
  mockTrackAudit.mockReset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "api key commands: the outbox row commits or rolls back with the key",
  () => {
    it("create writes one key and one outbox row of org A in the same transaction", async () => {
      await signInAs(world.alice, world.orgA);

      const result = await createApiKeyCommand(INPUT);

      expect(result.success).toBe(true);
      const keys = await keysOf(world.orgA.id);
      expect(keys).toHaveLength(1);
      const rows = await outboxRows();
      expect(rows).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: keys[0].id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(await writingTransaction("api_keys", keys[0].id)).toBe(
        rows[0].transaction,
      );
      expect(queuedProbe.delivered).toHaveLength(1);
    });

    it("create queues and delivers its event in the request scope of org A", async () => {
      await signInAs(world.alice, world.orgA);

      const result = await createApiKeyCommand(INPUT);

      expect(result).toEqual({
        success: true,
        data: { id: expect.any(String), plaintext: expect.any(String) },
      });
      expect(queuedProbe.scopes).toEqual([
        { at: "enqueue", scope: world.orgA.id },
        { at: "delivery", scope: world.orgA.id },
      ]);
    });

    it("create that fails after the outbox insert leaves neither the key nor the outbox row", async () => {
      await signInAs(world.alice, world.orgA);
      queuedProbe.failAfterInsert = true;

      const result = await createApiKeyCommand(INPUT);

      expect(result).toEqual({
        success: false,
        code: "api-keys.create-failed",
        error: "Could not create the key",
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(await keysOf(world.orgA.id)).toEqual([]);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
      expect(mockTrackAudit).not.toHaveBeenCalled();
    });

    it("revoke writes the outbox row in the transaction of the update", async () => {
      const key = await seedKey(world.orgA.id);
      await signInAs(world.alice, world.orgA);

      const result = await revokeApiKeyCommand({ id: key.id });

      expect(result).toEqual({ success: true });
      const rows = await outboxRows();
      expect(rows).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: key.id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(await writingTransaction("api_keys", key.id)).toBe(
        rows[0].transaction,
      );
    });

    it.each([
      [
        "revoke",
        revokeApiKeyCommand,
        "api-keys.revoke-failed",
        "Could not revoke the key",
      ],
      [
        "delete",
        deleteApiKeyCommand,
        "api-keys.delete-failed",
        "Could not delete the key",
      ],
    ])(
      "%s that fails after the outbox insert keeps the key active and leaves no outbox row",
      async (_name, command, code, error) => {
        const key = await seedKey(world.orgA.id);
        await signInAs(world.alice, world.orgA);
        queuedProbe.failAfterInsert = true;

        const result = await command({ id: key.id });

        expect(result).toEqual({ success: false, code, error });
        expect(queuedProbe.inserted).toBe(1);
        expect(await keysOf(world.orgA.id)).toEqual([
          { id: key.id, revokedAt: null },
        ]);
        expect(await outboxRows()).toEqual([]);
        expect(queuedProbe.delivered).toEqual([]);
      },
    );

    it("delete removes org A's key with one outbox row of org A and keeps org B's key", async () => {
      const own = await seedKey(world.orgA.id);
      const foreign = await seedKey(world.orgB.id);
      await signInAs(world.alice, world.orgA);

      const result = await deleteApiKeyCommand({ id: own.id });

      expect(result).toEqual({ success: true });
      expect(await keysOf(world.orgA.id)).toEqual([]);
      expect(await keysOf(world.orgB.id)).toEqual([
        { id: foreign.id, revokedAt: null },
      ]);
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: own.id },
          transaction: expect.any(String),
        },
      ]);
    });

    it.each([
      ["revoke", revokeApiKeyCommand],
      ["delete", deleteApiKeyCommand],
    ])(
      "%s of org A's key from org B finds no key and writes no outbox row",
      async (_name, command) => {
        const key = await seedKey(world.orgA.id);
        await signInAs(world.bob, world.orgB);

        const result = await command({ id: key.id });

        expect(result).toEqual({
          success: false,
          code: "api-keys.key-not-found",
          error: "Key not found",
        });
        expect(await keysOf(world.orgA.id)).toEqual([
          { id: key.id, revokedAt: null },
        ]);
        expect(await outboxRows()).toEqual([]);
      },
    );
  },
);
