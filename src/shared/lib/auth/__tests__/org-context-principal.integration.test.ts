import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockRedirect } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "session=anna" }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: mockGetSession } },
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
import {
  runInRequestOrganization,
  TenantScopeError,
} from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getOrgContext, NoOrganizationError } from "../org-context";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "../request-principal";

const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000dead";

let anna: string;
let basia: string;
let orgA: string;
let orgB: string;
let orgC: string;

function basiaIn(
  organizationId: string,
  overrides: Partial<RequestPrincipal> = {},
): RequestPrincipal {
  return {
    channel: "mcp",
    userId: basia,
    organizationId,
    accountRole: "user",
    credentialId: "client-1",
    scopes: ["mcp:read"],
    correlationId: "0190a000-0000-7000-8000-000000000001",
    ...overrides,
  };
}

function contextOf(principal: RequestPrincipal) {
  return runWithRequestPrincipal(principal, () => getOrgContext());
}

async function nextContextAfter(change: () => Promise<unknown>) {
  const principal = basiaIn(orgA);
  await contextOf(principal);
  await change();
  return contextOf(principal).catch((error: unknown) => error);
}

beforeEach(async () => {
  await resetDatabase();
  anna = (await createUser({ email: "anna@example.com" })).id;
  basia = (await createUser({ email: "basia@example.com", role: "superadmin" }))
    .id;
  orgA = (
    await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [
        { userId: anna, role: "owner" },
        { userId: basia, role: "member" },
      ],
    })
  ).id;
  orgB = (
    await createOrganization({
      name: "Org B",
      createdAt: new Date("2026-01-02T00:00:00.000Z"),
      members: [{ userId: basia, role: "owner" }],
    })
  ).id;
  orgC = (
    await createOrganization({
      name: "Org C",
      createdAt: new Date("2026-01-03T00:00:00.000Z"),
      members: [{ userId: anna, role: "owner" }],
    })
  ).id;
  await prisma.organization.update({
    where: { id: orgA },
    data: { timezone: "Europe/Warsaw" },
  });
  mockGetSession.mockResolvedValue({
    user: { id: anna, role: "user" },
    session: { id: "s-anna", activeOrganizationId: orgA, impersonatedBy: null },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getOrgContext under a request principal on a real database", () => {
  it("is a member in A although the user owns B and another user is signed in", async () => {
    await expect(contextOf(basiaIn(orgA))).resolves.toStrictEqual({
      userId: basia,
      organizationId: orgA,
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      impersonatedBy: null,
      timezone: "Europe/Warsaw",
    });
  });

  it("is the owner in B with a principal for B", async () => {
    await expect(contextOf(basiaIn(orgB))).resolves.toMatchObject({
      organizationId: orgB,
      orgRole: "owner",
      memberRole: "owner",
      timezone: "UTC",
    });
  });

  it("keeps parallel principals for A and B apart", async () => {
    const [inA, inB] = await Promise.all([
      contextOf(basiaIn(orgA)),
      contextOf(basiaIn(orgB)),
    ]);

    expect([inA.organizationId, inA.orgRole]).toEqual([orgA, "member"]);
    expect([inB.organizationId, inB.orgRole]).toEqual([orgB, "owner"]);
  });

  it("refuses a superadmin in C, where the user has no membership", async () => {
    await expect(
      contextOf(basiaIn(orgC, { accountRole: "superadmin" })),
    ).rejects.toBeInstanceOf(NoOrganizationError);
  });

  it("refuses an unknown user and an unknown organization", async () => {
    await expect(
      contextOf(basiaIn(orgA, { userId: UNKNOWN_ID })),
    ).rejects.toBeInstanceOf(NoOrganizationError);
    await expect(contextOf(basiaIn(UNKNOWN_ID))).rejects.toBeInstanceOf(
      NoOrganizationError,
    );
  });

  it.each([["userId"], ["organizationId"]])(
    "refuses a principal without %s instead of matching any member",
    async (field) => {
      await expect(
        contextOf({
          ...basiaIn(orgA),
          [field]: undefined,
        } as RequestPrincipal),
      ).rejects.toBeInstanceOf(NoOrganizationError);
    },
  );
});

describe("a change between two runs of one request principal", () => {
  it("of the role gives the new role", async () => {
    await expect(
      nextContextAfter(() =>
        prisma.member.updateMany({
          where: { organizationId: orgA, userId: basia },
          data: { role: "accountant" },
        }),
      ),
    ).resolves.toMatchObject({ orgRole: "member", memberRole: "accountant" });
  });

  it("that removes the membership refuses, and leaves B alone", async () => {
    await expect(
      nextContextAfter(() =>
        prisma.member.deleteMany({
          where: { organizationId: orgA, userId: basia },
        }),
      ),
    ).resolves.toBeInstanceOf(NoOrganizationError);
    await expect(contextOf(basiaIn(orgB))).resolves.toMatchObject({
      orgRole: "owner",
    });
  });

  it("that suspends the account refuses", async () => {
    await expect(
      nextContextAfter(() =>
        prisma.user.update({ where: { id: basia }, data: { banned: true } }),
      ),
    ).resolves.toBeInstanceOf(NoOrganizationError);
  });

  it("that deletes the organization refuses", async () => {
    await expect(
      nextContextAfter(() =>
        prisma.organization.delete({ where: { id: orgA } }),
      ),
    ).resolves.toBeInstanceOf(NoOrganizationError);
  });

  it("that deletes the user refuses", async () => {
    await expect(
      nextContextAfter(() => prisma.user.delete({ where: { id: basia } })),
    ).resolves.toBeInstanceOf(NoOrganizationError);
  });
});

describe("the tenant guard around a request principal", () => {
  it("lets the context and the rows of A through and refuses the rows of B", async () => {
    const outcome = await runWithRequestPrincipal(basiaIn(orgA), () =>
      runInRequestOrganization({ organizationId: orgA }, async () => {
        const { organizationId } = await getOrgContext();
        const own = await prisma.organizationModuleSetup.count({
          where: { organizationId },
        });
        const foreign = await prisma.organizationModuleSetup
          .count({ where: { organizationId: orgB } })
          .catch((error: unknown) => error);
        return { organizationId, own, foreign };
      }),
    );

    expect(outcome.organizationId).toBe(orgA);
    expect(outcome.own).toBe(0);
    expect(outcome.foreign).toBeInstanceOf(TenantScopeError);
  });
});
