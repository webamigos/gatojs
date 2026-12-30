import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  session: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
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
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => io.session.value) } },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { scopesOf, seenQueries } from "@/test/integration/query-scopes";
import { GET } from "../route";

interface World {
  annOfA: { id: string };
  annOfB: { id: string };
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
  io.session.value = {
    user: { id: user.id, role },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

function get(search: string): Promise<Response> {
  return GET(new Request(`http://localhost/api/audit-logs/actors${search}`));
}

beforeEach(async () => {
  await resetDatabase();
  io.session.value = null;
  const annOfA = await createUser({ email: "Ann@a.example" });
  const annOfB = await createUser({ email: "Ann@b.example" });
  const root = await createUser({
    email: "root@x.example",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: annOfA.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: annOfB.id, role: "owner" }],
  });
  await prisma.auditLog.createMany({
    data: [
      {
        organizationId: orgA.id,
        userId: annOfA.id,
        action: "member.invited",
        entityType: "member",
      },
      {
        organizationId: orgB.id,
        userId: annOfB.id,
        action: "member.invited",
        entityType: "member",
      },
    ],
  });
  world = { annOfA, annOfB, root, orgA, orgB };
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/audit-logs/actors", () => {
  it("finds the Ann of A and not the Ann of B, in the scope of A", async () => {
    await signInAs(world.annOfA, world.orgA);

    const response = await get("?query=ann");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      options: [{ value: world.annOfA.id, label: "Ann" }],
      hasMore: false,
    });
    expect(scopesOf("User.findMany")).toEqual([world.orgA.id]);
  });

  it("ignores an organizationId of B in the address", async () => {
    await signInAs(world.annOfA, world.orgA);

    const response = await get(`?query=ann&organizationId=${world.orgB.id}`);

    expect(await response.json()).toEqual({
      options: [{ value: world.annOfA.id, label: "Ann" }],
      hasMore: false,
    });
  });

  it("gives a superadmin in service mode of B only the people of B", async () => {
    await signInAs(world.root, world.orgB, "superadmin");

    const response = await get("");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      options: [{ value: world.annOfB.id, label: "Ann" }],
      hasMore: false,
    });
  });

  it("answers 403 to a user of A whose session names B and reads no names", async () => {
    await signInAs(world.annOfA, world.orgB);

    const response = await get("?query=ann");

    expect(response.status).toBe(403);
    expect(scopesOf("User.findMany")).toEqual([]);
  });

  it("answers 401 without a session and reads no names", async () => {
    const response = await get("?query=ann");

    expect(response.status).toBe(401);
    expect(scopesOf("User.findMany")).toEqual([]);
  });
});
