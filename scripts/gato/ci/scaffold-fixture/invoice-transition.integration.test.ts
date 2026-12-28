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

import { transitionInvoiceCommand } from "@/features/invoices/services/commands/transition-invoice-command";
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
  olga: { id: string };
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

async function seedInvoice(
  organizationId: string,
  status?: string,
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.invoice.create({
      data: { organizationId, status, statusSince: YESTERDAY },
      select: { id: true },
    }),
  );
  return id;
}

async function stored(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.invoice.findUnique({
      where: { id },
      select: { status: true, statusSince: true },
    }),
  );
}

async function historyOf(recordId: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      where: { recordId },
      select: {
        organizationId: true,
        workflow: true,
        transition: true,
        fromStatus: true,
        toStatus: true,
        actorUserId: true,
      },
    }),
  );
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const alice = await createUser({ email: "alice@example.com" });
  const olga = await createUser({ email: "olga@example.com" });
  const bob = await createUser({ email: "bob@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: YESTERDAY,
    members: [
      { userId: alice.id, role: "member" },
      { userId: olga.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: YESTERDAY,
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { alice, olga, orgA, orgB };
  await signInAs(alice, orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the generated transition command", () => {
  it("lets a member submit a draft, moves the date and writes the history", async () => {
    const id = await seedInvoice(world.orgA.id);

    expect(
      await transitionInvoiceCommand({
        recordId: id,
        transition: "submit",
        from: "draft",
      }),
    ).toMatchObject({
      success: true,
      data: {
        workflow: "invoices.invoice",
        recordId: id,
        from: "draft",
        to: "submitted",
      },
    });
    const after = await stored(id);
    expect(after?.status).toBe("submitted");
    expect(after?.statusSince.getTime()).toBeGreaterThan(YESTERDAY.getTime());
    expect(await historyOf(id)).toEqual([
      {
        organizationId: world.orgA.id,
        workflow: "invoices.invoice",
        transition: "submit",
        fromStatus: "draft",
        toStatus: "submitted",
        actorUserId: world.alice.id,
      },
    ]);
  });

  it("does not let a member approve, and lets an admin", async () => {
    const id = await seedInvoice(world.orgA.id, "submitted");
    const approve = { recordId: id, transition: "approve", from: "submitted" };

    expect(await transitionInvoiceCommand(approve)).toMatchObject({
      success: false,
      code: "core.denied",
    });
    expect(await stored(id)).toEqual({
      status: "submitted",
      statusSince: YESTERDAY,
    });
    expect(await historyOf(id)).toEqual([]);

    await signInAs(world.olga, world.orgA);
    expect(await transitionInvoiceCommand(approve)).toMatchObject({
      success: true,
      data: { to: "approved" },
    });
    expect((await stored(id))?.status).toBe("approved");
  });

  it("does not find an invoice of another organization and leaves it as it was", async () => {
    const id = await seedInvoice(world.orgB.id);

    expect(
      await transitionInvoiceCommand({
        recordId: id,
        transition: "submit",
        from: "draft",
      }),
    ).toMatchObject({ success: false, code: "workflows.record-not-found" });
    expect(await stored(id)).toEqual({
      status: "draft",
      statusSince: YESTERDAY,
    });
    expect(await historyOf(id)).toEqual([]);
  });

  it("refuses an id that is not a uuid", async () => {
    expect(
      await transitionInvoiceCommand({
        recordId: "1",
        transition: "submit",
        from: "draft",
      }),
    ).toMatchObject({ success: false, code: "core.invalid-input" });
  });

  it("changes nothing for a superadmin in service mode without the confirmation", async () => {
    const root = await createUser({
      email: "root@example.com",
      role: "superadmin",
    });
    const id = await seedInvoice(world.orgA.id);
    await signInAs(root, world.orgA, "superadmin");

    expect(
      await transitionInvoiceCommand({
        recordId: id,
        transition: "submit",
        from: "draft",
      }),
    ).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect((await stored(id))?.status).toBe("draft");
  });
});
