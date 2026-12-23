import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { currentHeaders } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
}));

vi.mock("@/gato.config", async () => ({
  default: {
    ...(await import("@/features/users/__tests__/organization-role-fixture"))
      .ROLES_OF_F,
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/english-translations"))
      .englishIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { getUserAccountsQuery } from "../user-account-queries";

let world: {
  admin: { id: string };
  orgA: { id: string };
  orgB: { id: string };
};

async function signInAs(
  userId: string,
  activeOrganizationId: string,
): Promise<void> {
  const session = await createSession({ userId, activeOrganizationId });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  currentHeaders.value = new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function organizationRolesByEmail(): Promise<
  Record<string, string | null>
> {
  const rows = await getUserAccountsQuery();
  return Object.fromEntries(
    rows.map((row) => [row.email, row.organizationRole]),
  );
}

beforeEach(async () => {
  currentHeaders.value = new Headers();
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const u = await createUser({ email: "u@a.example" });
  await createUser({ email: "nobody@example.com" });
  const adminOfB = await createUser({ email: "admin@b.example" });
  const ownerB = await createUser({ email: "owner@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: adminOfB.id, role: "admin" },
      { userId: u.id, role: "admin" },
    ],
  });
  await prisma.member.create({
    data: { organizationId: orgA.id, userId: u.id, role: "accountant" },
  });
  world = { admin, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("getUserAccountsQuery: the organization role in the active organization", () => {
  it("in A: U is accountant, a user without membership and users of B only have none", async () => {
    await signInAs(world.admin.id, world.orgA.id);

    expect(await organizationRolesByEmail()).toEqual({
      "admin@a.example": "owner",
      "u@a.example": "accountant",
      "nobody@example.com": null,
      "admin@b.example": null,
      "owner@b.example": null,
    });
  });
});
