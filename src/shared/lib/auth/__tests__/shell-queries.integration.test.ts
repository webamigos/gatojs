import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession } = vi.hoisted(() => ({
  currentSession: { value: null as unknown },
}));

vi.mock("react", async (importOriginal) =>
  (await import("@/test/request-scope")).reactWithRequestScope(
    await importOriginal<object>(),
  ),
);
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => currentSession.value } },
}));

import { getSwitchableOrganizationsQuery } from "@/features/organizations/services/queries/switchable-organizations-query";
import {
  getOrgContext,
  NoOrganizationError,
} from "@/shared/lib/auth/org-context";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import { withRequest } from "@/test/request-scope";

const A1 = "00000000-0000-4000-8000-0000000000a1";
const A2 = "00000000-0000-4000-8000-0000000000a2";

let world: {
  annId: string;
  bobId: string;
  rootId: string;
  acmeId: string;
  betaId: string;
  gammaId: string;
};
let logs: LogCapture;
let recorded: unknown[];

function signIn(
  userId: string,
  activeOrganizationId: string | null,
  role = "user",
): void {
  currentSession.value = {
    user: { id: userId, role },
    session: { id: "s-1", activeOrganizationId, impersonatedBy: null },
  };
}

async function createOrganizationIn(
  timezone: string,
  name: string,
  memberIds: string[],
): Promise<string> {
  const { id } = await createOrganization({
    name,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: memberIds.map((userId) => ({ userId, role: "member" as const })),
  });
  await prisma.organization.update({ where: { id }, data: { timezone } });
  return id;
}

beforeEach(async () => {
  await resetDatabase();
  const ann = await createUser({ email: "ann@acme.example" });
  const bob = await createUser({ email: "bob@acme.example" });
  const root = await createUser({
    email: "root@service.example",
    role: "superadmin",
  });
  world = {
    annId: ann.id,
    bobId: bob.id,
    rootId: root.id,
    gammaId: await createOrganizationIn("Asia/Tokyo", "Gamma", []),
    betaId: await createOrganizationIn("America/New_York", "Beta", [ann.id]),
    acmeId: await createOrganizationIn("Europe/Warsaw", "Acme", [
      ann.id,
      bob.id,
    ]),
  };
  logs = captureLogs();
  recorded = [];
  installDevtoolsSink(
    {
      record(kind, data) {
        recorded.push({ kind, data });
      },
    },
    () => undefined,
  );
});

afterEach(() => {
  removeDevtoolsSink();
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the organization context", () => {
  it("gives a member of Acme the timezone of Acme", async () => {
    signIn(world.bobId, world.acmeId);

    await expect(withRequest(getOrgContext)).resolves.toEqual({
      userId: world.bobId,
      organizationId: world.acmeId,
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
  });

  it.each(["user", "admin"])(
    "refuses a %s of Acme whose active organization is Beta and keeps the timezone of Beta out of the logs",
    async (role) => {
      signIn(world.bobId, world.betaId, role);

      const failure = await withRequest(getOrgContext).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(NoOrganizationError);
      expect((failure as Error).message).toBe(
        "User is not a member of the active organization",
      );
      expect(recorded).toContainEqual({
        kind: "context",
        data: expect.objectContaining({ outcome: "no-organization" }),
      });
      expect(JSON.stringify([logs.records, recorded])).not.toContain(
        "America/New_York",
      );
    },
  );

  it("gives a superadmin without membership service mode and the timezone of the entered organization", async () => {
    signIn(world.rootId, world.betaId, "superadmin");

    await expect(withRequest(getOrgContext)).resolves.toEqual({
      userId: world.rootId,
      organizationId: world.betaId,
      orgRole: "owner",
      memberRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
      impersonatedBy: null,
      timezone: "America/New_York",
    });
  });

  it.each([
    ["its former member", "user"],
    ["a superadmin", "superadmin"],
  ])("refuses a deleted organization for %s", async (_label, role) => {
    signIn(
      role === "superadmin" ? world.rootId : world.annId,
      world.betaId,
      role,
    );
    await prisma.organization.delete({ where: { id: world.betaId } });

    await expect(withRequest(getOrgContext)).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });
});

describe("the organizations of the switcher", () => {
  it.each([
    [
      "before the context is known",
      async () => {
        const switcher = getSwitchableOrganizationsQuery();
        await getOrgContext();
        return switcher;
      },
    ],
    [
      "after the context is known",
      async () => {
        await getOrgContext();
        return getSwitchableOrganizationsQuery();
      },
    ],
  ])(
    "are Acme and Beta and never Gamma for a member of both, read %s",
    async (_when, read) => {
      signIn(world.annId, world.betaId);

      await expect(withRequest(read)).resolves.toEqual([
        { id: world.acmeId, name: "Acme", isMember: true },
        { id: world.betaId, name: "Beta", isMember: true },
      ]);
    },
  );

  it("are the user's own when the context is refused at the same time", async () => {
    signIn(world.bobId, world.betaId);

    const [context, switcher] = await withRequest(() =>
      Promise.allSettled([getOrgContext(), getSwitchableOrganizationsQuery()]),
    );

    expect(context).toMatchObject({
      status: "rejected",
      reason: { name: "NoOrganizationError" },
    });
    expect(switcher).toEqual({
      status: "fulfilled",
      value: [{ id: world.acmeId, name: "Acme", isMember: true }],
    });
  });

  it.each([
    ["a member of both", "user", true],
    ["a superadmin", "superadmin", false],
  ])(
    "list a1 before a2 every time when both are named Acme, for %s",
    async (_label, role, isMember) => {
      await prisma.organization.deleteMany({
        where: { id: { in: [world.acmeId, world.betaId, world.gammaId] } },
      });
      for (const [id, slug] of [
        [A2, "acme-2"],
        [A1, "acme-1"],
      ] as const) {
        await prisma.organization.create({
          data: {
            id,
            slug,
            name: "Acme",
            members: { create: { userId: world.annId, role: "member" } },
          },
        });
      }
      signIn(isMember ? world.annId : world.rootId, null, role);
      const expected = [
        { id: A1, name: "Acme", isMember },
        { id: A2, name: "Acme", isMember },
      ];

      const first = await withRequest(getSwitchableOrganizationsQuery);
      await prisma.organization.update({
        where: { id: A1 },
        data: { logo: "a1.png" },
      });
      const afterChangeOfA1 = await withRequest(
        getSwitchableOrganizationsQuery,
      );
      await prisma.organization.update({
        where: { id: A2 },
        data: { logo: "a2.png" },
      });
      const afterChangeOfA2 = await withRequest(
        getSwitchableOrganizationsQuery,
      );

      expect(first).toEqual(expected);
      expect(afterChangeOfA1).toEqual(expected);
      expect(afterChangeOfA2).toEqual(expected);
    },
  );
});
