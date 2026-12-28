import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: vi.fn(async () => undefined),
}));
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
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => currentSession.value) } },
}));

import { archiveOrderCommand } from "@/features/shop/services/commands/archive-order-command";
import { deleteOrderCommand } from "@/features/shop/services/commands/delete-order-command";
import { restoreOrderCommand } from "@/features/shop/services/commands/restore-order-command";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const YESTERDAY = new Date(Date.now() - 24 * 60 * 60 * 1000);

interface World {
  alice: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

let world: World;

async function signInAs(
  user: { id: string },
  organization: { id: string },
  role = "user",
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

async function seedOrder(
  organizationId: string,
  archiveReason: string | null = null,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.order.create({
      data:
        archiveReason === null
          ? { organizationId }
          : {
              organizationId,
              archivedAt: YESTERDAY,
              archivedById: world.alice.id,
              archiveReason,
            },
      select: { id: true },
    }),
  );
  return id;
}

async function stored(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.order.findFirst({
      where: { id, archivedAt: anyArchiveState },
      select: { archivedAt: true, archivedById: true, archiveReason: true },
    }),
  );
}

async function listedOrders(organizationId: string): Promise<string[]> {
  const orders = await prisma.order.findMany({
    where: { organizationId },
    select: { id: true },
  });
  return orders.map(({ id }) => id);
}

const ACTIVE = { archivedAt: null, archivedById: null, archiveReason: null };

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const alice = await createUser({ email: "alice@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: YESTERDAY,
    members: [{ userId: alice.id, role: "member" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: YESTERDAY,
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { alice, orgA, orgB };
  await signInAs(alice, orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the generated archive and restore commands", () => {
  it("hide an order from a plain list with its reason and bring it back without it", async () => {
    const id = await seedOrder(world.orgA.id);

    expect(
      await archiveOrderCommand({ recordId: id, reason: "Duplicate" }),
    ).toEqual({ success: true, data: { recordId: id } });
    expect(await listedOrders(world.orgA.id)).toEqual([]);
    expect(await stored(id)).toEqual({
      archivedAt: expect.any(Date),
      archivedById: world.alice.id,
      archiveReason: "Duplicate",
    });

    expect(await restoreOrderCommand({ recordId: id })).toEqual({
      success: true,
      data: { recordId: id },
    });
    expect(await listedOrders(world.orgA.id)).toEqual([id]);
    expect(await stored(id)).toEqual(ACTIVE);
  });

  it("refuse an archive without the required reason", async () => {
    const id = await seedOrder(world.orgA.id);

    expect(await archiveOrderCommand({ recordId: id })).toMatchObject({
      success: false,
      code: "core.archive-reason-required",
    });
    expect(await stored(id)).toEqual(ACTIVE);
  });

  it("refuse the orders of another organization and leave them as they were", async () => {
    const active = await seedOrder(world.orgB.id);
    const archived = await seedOrder(world.orgB.id, "Older");

    expect(
      await archiveOrderCommand({ recordId: active, reason: "Duplicate" }),
    ).toMatchObject({ success: false, code: "core.record-not-found" });
    expect(await restoreOrderCommand({ recordId: archived })).toMatchObject({
      success: false,
      code: "core.record-not-found",
    });
    expect(await stored(active)).toEqual(ACTIVE);
    expect(await stored(archived)).toEqual({
      archivedAt: YESTERDAY,
      archivedById: world.alice.id,
      archiveReason: "Older",
    });
  });

  it("refuse an id that is not a uuid", async () => {
    expect(
      await archiveOrderCommand({ recordId: "1", reason: "Duplicate" }),
    ).toMatchObject({ success: false, code: "core.invalid-input" });
    expect(await restoreOrderCommand({ recordId: "1" })).toMatchObject({
      success: false,
      code: "core.invalid-input",
    });
  });

  it("change nothing for a superadmin in service mode without the confirmation", async () => {
    const root = await createUser({
      email: "root@example.com",
      role: "superadmin",
    });
    const id = await seedOrder(world.orgA.id);
    await signInAs(root, world.orgA, "superadmin");

    expect(
      await archiveOrderCommand({ recordId: id, reason: "Duplicate" }),
    ).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(await stored(id)).toEqual(ACTIVE);
  });
});

describe("the generated delete command of an archivable model", () => {
  it.each([
    ["an active", null],
    ["an archived", "Older"],
  ])("deletes %s order for good", async (_state, reason) => {
    const id = await seedOrder(world.orgA.id, reason);

    expect(await deleteOrderCommand({ id })).toEqual({
      success: true,
      data: null,
    });
    expect(await stored(id)).toBeNull();
  });

  it("keeps an archived order of another organization", async () => {
    const id = await seedOrder(world.orgB.id, "Older");

    expect(await deleteOrderCommand({ id })).toMatchObject({
      success: false,
      code: "shop.delete-order-not-found",
    });
    expect((await stored(id))?.archiveReason).toBe("Older");
  });
});
