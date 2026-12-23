import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession, readMockedSession } = vi.hoisted(() => {
  const currentSession = {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  };
  async function readMockedSession(args?: {
    query?: { disableCookieCache?: boolean };
  }) {
    const cached = currentSession.value;
    if (!cached || !args?.query?.disableCookieCache) {
      return cached;
    }
    const { readActiveOrganizationId } =
      await import("@/test/integration/database");
    return {
      user: cached.user,
      session: {
        ...cached.session,
        activeOrganizationId: await readActiveOrganizationId(cached.session.id),
      },
    };
  }
  return { currentSession, readMockedSession };
});

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(readMockedSession) } },
}));
vi.mock("@/gato.config", async () => ({
  default: {
    ...(await import("./member-role-fixture")).F,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/server-registry.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server-registry.generated")>()),
  gatoConfig: (await import("./member-role-fixture")).F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } = await import("./member-role-fixture");
  return { modules: applyGatoConfig(fixtureModules, F) };
});

import { prisma } from "@/shared/lib/prisma";
import { getOrgContext, NoOrganizationError } from "../org-context";
import { can } from "../permissions";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

interface World {
  user: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  orgC: { id: string };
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

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const user = await createUser({ email: "u@a.example" });
  const other = await createUser({ email: "other@c.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [],
  });
  const orgC = await createOrganization({
    name: "Org C",
    createdAt: new Date("2026-03-01T00:00:00.000Z"),
    members: [{ userId: other.id, role: "owner" }],
  });
  await prisma.member.create({
    data: {
      organizationId: orgA.id,
      userId: user.id,
      role: "accountant",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    },
  });
  await prisma.member.create({
    data: {
      organizationId: orgB.id,
      userId: user.id,
      role: "member",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
    },
  });
  world = { user, orgA, orgB, orgC };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getOrgContext member role across organizations on a real database", () => {
  it("is a plain member without the accountant grant while organization B is active", async () => {
    await signInAs(world.user, world.orgB);

    const context = await getOrgContext();

    expect(context).toMatchObject({
      organizationId: world.orgB.id,
      orgRole: "member",
      memberRole: "member",
    });
    expect(can(context, "uploads.delete-others")).toBe(false);
  });

  it("is an accountant with the grant while organization A is active", async () => {
    await signInAs(world.user, world.orgA);

    const context = await getOrgContext();

    expect(context).toMatchObject({
      organizationId: world.orgA.id,
      orgRole: "member",
      memberRole: "accountant",
    });
    expect(can(context, "uploads.delete-others")).toBe(true);
  });

  it("refuses an organization where the user has no membership, despite the accountant role elsewhere", async () => {
    await signInAs(world.user, world.orgC);

    await expect(getOrgContext()).rejects.toBeInstanceOf(NoOrganizationError);
  });
});
