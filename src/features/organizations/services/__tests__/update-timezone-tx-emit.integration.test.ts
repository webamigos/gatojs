import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  return queuedProbeRegistry({
    module: "organizations",
    declared: {},
    subscribedTo: ["organizations.timezone-changed"],
    subjectField: "timezone",
  });
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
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
import { updateOrganizationTimezoneCommand } from "../commands/update-timezone-command";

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

async function storedZones() {
  return prisma.organization.findMany({
    select: { id: true, timezone: true },
    orderBy: { createdAt: "asc" },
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
  "updateOrganizationTimezoneCommand: the outbox row commits or rolls back with the zone",
  () => {
    it("writes one outbox row of org A in the transaction of the update and none for org B", async () => {
      await signInAs(world.alice, world.orgA);

      const result = await updateOrganizationTimezoneCommand({
        timezone: "Europe/Warsaw",
      });

      expect(result).toEqual({
        success: true,
        data: { timezone: "Europe/Warsaw" },
      });
      expect(await storedZones()).toEqual([
        { id: world.orgA.id, timezone: "Europe/Warsaw" },
        { id: world.orgB.id, timezone: null },
      ]);
      const rows = await outboxRows();
      expect(rows).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: "Europe/Warsaw" },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(await writingTransaction("organizations", world.orgA.id)).toBe(
        rows[0].transaction,
      );
      expect(queuedProbe.delivered).toHaveLength(1);
    });

    it("a failure after the outbox insert keeps the old zone and leaves no outbox row", async () => {
      await signInAs(world.alice, world.orgA);
      queuedProbe.failAfterInsert = true;

      const result = await updateOrganizationTimezoneCommand({
        timezone: "Europe/Warsaw",
      });

      expect(result).toEqual({
        success: false,
        code: "organizations.timezone-failed",
        error: "Could not change the time zone",
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(await storedZones()).toEqual([
        { id: world.orgA.id, timezone: null },
        { id: world.orgB.id, timezone: null },
      ]);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
    });
  },
);
