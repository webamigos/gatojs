import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({
  value: null as null | {
    user: { id: string; role: string };
    session: { id: string; activeOrganizationId: string | null };
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => session.value } },
}));
vi.mock("../enabled", () => ({ isDevtoolsEnabled: () => true }));
vi.mock("next/headers", () => ({
  headers: vi.fn(
    async () =>
      new Headers({ referer: "http://localhost:3000/en/admin/users" }),
  ),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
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
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { devtoolsGuardState } from "../guard-state";

let alice: { id: string };
let root: { id: string };
let orgA: { id: string };

async function signInAs(user: { id: string }, role: string): Promise<void> {
  const { id } = await createSession({
    userId: user.id,
    activeOrganizationId: orgA.id,
  });
  session.value = {
    user: { id: user.id, role },
    session: { id, activeOrganizationId: orgA.id },
  };
}

beforeEach(async () => {
  await resetDatabase();
  session.value = null;
  alice = await createUser({ email: "alice@a.example", role: "admin" });
  root = await createUser({ email: "root@x.example", role: "superadmin" });
  const bob = await createUser({ email: "bob@b.example", role: "admin" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("devtoolsGuardState in the request scope", () => {
  it("reads the accounts in the scope of A and still counts the admin of B", async () => {
    await signInAs(alice, "admin");

    const result = await devtoolsGuardState();

    expect(result).toStrictEqual({
      success: true,
      data: {
        suspended: false,
        banExpires: null,
        sessionGate: { authoritative: false, path: "/admin/users" },
        activeAdmins: 3,
        isLastActiveAdmin: false,
      },
    });
    expect(scopesOf("User.findMany")).toEqual([orgA.id]);
  });

  it("reads no account in service mode without the confirmation", async () => {
    await signInAs(root, "superadmin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: false,
      code: "core.service-mode-confirmation-required",
    });
    expect(scopesOf("User.findMany")).toEqual([]);
  });

  it("sends a visitor without a session away and reads no account", async () => {
    await expect(devtoolsGuardState()).rejects.toThrow("NEXT_REDIRECT");
    expect(scopesOf("User.findMany")).toEqual([]);
  });
});
