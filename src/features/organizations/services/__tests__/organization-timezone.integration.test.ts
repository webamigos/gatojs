import fs from "node:fs";
import path from "node:path";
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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "pl",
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
  auth: { api: { getSession: vi.fn(readMockedSession) } },
}));

import { prisma } from "@/shared/lib/prisma";
import { appTimezone, getOrgContext } from "@/shared/lib/auth/org-context";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { updateOrganizationTimezoneCommand } from "../commands/update-timezone-command";
import { getOrganizationSettingsQuery } from "../queries/organization-settings-query";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

interface World {
  alice: { id: string };
  carol: { id: string };
  bob: { id: string };
  root: { id: string };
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

async function storedZone(organization: { id: string }) {
  const row = await prisma.organization.findUniqueOrThrow({
    where: { id: organization.id },
    select: { timezone: true },
  });
  return row.timezone;
}

async function setStoredZone(
  organization: { id: string },
  timezone: string | null,
) {
  await prisma.organization.update({
    where: { id: organization.id },
    data: { timezone },
  });
}

const hasAuditLogs = fs.existsSync(
  path.join(process.cwd(), "src/features/audit-logs/module.ts"),
);

type TimezoneAuditRow = {
  action: string;
  entityType: string;
  entityId: string;
  userId: string;
  serviceMode: boolean;
  oldData: unknown;
  newData: unknown;
};

type AuditLogReader = {
  auditLog: {
    findMany(args: unknown): Promise<TimezoneAuditRow[]>;
    count(args: unknown): Promise<number>;
  };
};

function auditLogModel() {
  // WHY: the auditLog model exists only with the audit-logs module; projects without it still type-check.
  return (prisma as unknown as AuditLogReader).auditLog;
}

async function timezoneAuditRows(organization: {
  id: string;
}): Promise<TimezoneAuditRow[]> {
  if (!hasAuditLogs) {
    return [];
  }
  return auditLogModel().findMany({
    where: {
      organizationId: organization.id,
      action: "organization.timezone_changed",
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  const alice = await createUser({ email: "alice@a.example" });
  const carol = await createUser({ email: "carol@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const root = await createUser({
    email: "root@service.example",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: alice.id, role: "owner" },
      { userId: carol.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  world = { alice, carol, bob, root, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("organization timezone on a real database", () => {
  it("a new organization has no stored zone", async () => {
    expect(await storedZone(world.orgA)).toBeNull();
    expect(await storedZone(world.orgB)).toBeNull();
  });

  it("the context of a member of a new organization carries the app default UTC", async () => {
    await signInAs(world.alice, world.orgA);

    await expect(getOrgContext()).resolves.toEqual({
      userId: world.alice.id,
      organizationId: world.orgA.id,
      orgRole: "owner",
      memberRole: "owner",
      userRole: "user",
      serviceMode: false,
      timezone: "UTC",
      impersonatedBy: null,
    });
    expect(appTimezone()).toBe("UTC");
  });

  it("the context carries the zone stored on the active organization, not another one", async () => {
    await setStoredZone(world.orgA, "America/New_York");
    await setStoredZone(world.orgB, "Asia/Tokyo");
    await signInAs(world.carol, world.orgA);

    await expect(getOrgContext()).resolves.toMatchObject({
      organizationId: world.orgA.id,
      timezone: "America/New_York",
    });
  });

  it("a superadmin entering B without membership gets B's zone in service mode", async () => {
    await setStoredZone(world.orgA, "America/New_York");
    await setStoredZone(world.orgB, "Asia/Tokyo");
    await signInAs(world.root, world.orgB, "superadmin");

    await expect(getOrgContext()).resolves.toMatchObject({
      organizationId: world.orgB.id,
      serviceMode: true,
      timezone: "Asia/Tokyo",
    });
  });
});

describe("updateOrganizationTimezoneCommand isolation on a real database", () => {
  it("A's owner sets A's zone; B keeps none", async () => {
    await signInAs(world.alice, world.orgA);

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: true,
      data: { timezone: "Europe/Warsaw" },
    });
    expect(await storedZone(world.orgA)).toBe("Europe/Warsaw");
    expect(await storedZone(world.orgB)).toBeNull();
  });

  it.skipIf(!hasAuditLogs)(
    "writes one organization.timezone_changed audit row in A and none in B",
    async () => {
      await signInAs(world.alice, world.orgA);

      await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });

      const rowsA = await timezoneAuditRows(world.orgA);
      expect(rowsA).toHaveLength(1);
      expect(rowsA[0]).toMatchObject({
        action: "organization.timezone_changed",
        entityType: "organization",
        entityId: world.orgA.id,
        userId: world.alice.id,
        oldData: { timezone: null },
        newData: { timezone: "Europe/Warsaw" },
      });
      expect(await timezoneAuditRows(world.orgB)).toEqual([]);
    },
  );

  it("an organizationId of B in the input still changes only A", async () => {
    await signInAs(world.alice, world.orgA);

    await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
      organizationId: world.orgB.id,
    });

    expect(await storedZone(world.orgA)).toBe("Europe/Warsaw");
    expect(await storedZone(world.orgB)).toBeNull();
    expect(await timezoneAuditRows(world.orgB)).toEqual([]);
  });

  it("A's plain member is refused, A keeps its zone and no audit row is written", async () => {
    await setStoredZone(world.orgA, "Asia/Tokyo");
    await signInAs(world.carol, world.orgA);

    const result = await updateOrganizationTimezoneCommand({
      timezone: "Europe/Warsaw",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.timezone-denied",
      error: "Brak uprawnień do zmiany ustawień organizacji",
    });
    expect(await storedZone(world.orgA)).toBe("Asia/Tokyo");
    expect(
      hasAuditLogs
        ? await withoutTenantScope("test assertion", () =>
            auditLogModel().count({
              where: { action: "organization.timezone_changed" },
            }),
          )
        : 0,
    ).toBe(0);
  });

  it.skipIf(!hasAuditLogs)(
    "the same zone again writes no second audit row",
    async () => {
      await signInAs(world.alice, world.orgA);

      await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });
      await updateOrganizationTimezoneCommand({ timezone: "Europe/Warsaw" });

      expect(await timezoneAuditRows(world.orgA)).toHaveLength(1);
    },
  );

  it.skipIf(!hasAuditLogs)(
    "a superadmin in B with B's confirmation changes only B, and the audit row is marked service mode",
    async () => {
      await signInAs(world.root, world.orgB, "superadmin");

      const result = await updateOrganizationTimezoneCommand(
        { timezone: "Asia/Tokyo" },
        { serviceModeConfirmed: true, organizationId: world.orgB.id },
      );

      expect(result).toEqual({
        success: true,
        data: { timezone: "Asia/Tokyo" },
      });
      expect(await storedZone(world.orgB)).toBe("Asia/Tokyo");
      expect(await storedZone(world.orgA)).toBeNull();
      const rowsB = await timezoneAuditRows(world.orgB);
      expect(rowsB).toHaveLength(1);
      expect(rowsB[0]).toMatchObject({
        userId: world.root.id,
        serviceMode: true,
        oldData: { timezone: null },
        newData: { timezone: "Asia/Tokyo" },
      });
      expect(await timezoneAuditRows(world.orgA)).toEqual([]);
    },
  );
});

describe("getOrganizationSettingsQuery isolation on a real database", () => {
  beforeEach(async () => {
    await setStoredZone(world.orgA, "America/New_York");
    await setStoredZone(world.orgB, "Asia/Tokyo");
  });

  it("A's context reads A's stored zone, not B's", async () => {
    await signInAs(world.alice, world.orgA);

    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: world.orgA.id,
      timezone: "America/New_York",
      effectiveTimezone: "America/New_York",
      appTimezone: "UTC",
    });
  });

  it("B's context reads B's stored zone, not A's", async () => {
    await signInAs(world.bob, world.orgB);

    await expect(getOrganizationSettingsQuery()).resolves.toEqual({
      organizationId: world.orgB.id,
      timezone: "Asia/Tokyo",
      effectiveTimezone: "Asia/Tokyo",
      appTimezone: "UTC",
    });
  });
});
