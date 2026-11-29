import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { envOverrides } = vi.hoisted(() => ({
  envOverrides: {} as Record<string, unknown>,
}));

vi.mock("@/server-registry.generated", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/server-registry.generated")>();
  const realEnv = actual.env;
  return {
    ...actual,
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          typeof key === "string" && key in envOverrides
            ? envOverrides[key]
            : Reflect.get(realEnv, key),
      },
    ),
  };
});
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: {
  alice: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  headersA: Headers;
};

async function headersFor(sessionId: string): Promise<Headers> {
  const session = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    session.token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function postToAuth(
  path: string,
  headers: Headers,
  body: unknown,
): Promise<Response> {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("content-type", "application/json");
  requestHeaders.set("origin", "http://localhost:3000");
  return auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify(body),
    }),
  );
}

async function storedZone(organizationId: string): Promise<string | null> {
  const row = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { timezone: true },
  });
  return row.timezone;
}

async function settle(call: () => Promise<unknown>): Promise<void> {
  await call().catch(() => undefined);
}

beforeEach(async () => {
  for (const key of Object.keys(envOverrides)) {
    delete envOverrides[key];
  }
  await resetDatabase();
  const alice = await createUser({ email: "alice@a.example", role: "admin" });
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
  const session = await createSession({
    userId: alice.id,
    activeOrganizationId: orgA.id,
  });
  world = { alice, orgA, orgB, headersA: await headersFor(session.id) };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("better-auth cannot set the organization timezone", () => {
  it("auth.api.updateOrganization with a timezone in data leaves the stored zone null", async () => {
    await settle(() =>
      auth.api.updateOrganization({
        headers: world.headersA,
        body: {
          organizationId: world.orgA.id,
          data: { name: "Org A renamed", timezone: "Asia/Tokyo" } as {
            name: string;
          },
        },
      }),
    );

    expect(await storedZone(world.orgA.id)).toBeNull();
    expect(await storedZone(world.orgB.id)).toBeNull();
  });

  it("POST /organization/update with a timezone leaves the stored zone null", async () => {
    await postToAuth("/organization/update", world.headersA, {
      organizationId: world.orgA.id,
      data: { name: "Org A renamed", timezone: "Asia/Tokyo" },
    });

    expect(await storedZone(world.orgA.id)).toBeNull();
  });

  it("POST /organization/update cannot clear a stored zone either", async () => {
    await prisma.organization.update({
      where: { id: world.orgA.id },
      data: { timezone: "Europe/Warsaw" },
    });

    await postToAuth("/organization/update", world.headersA, {
      organizationId: world.orgA.id,
      data: { name: "Org A renamed", timezone: null },
    });

    expect(await storedZone(world.orgA.id)).toBe("Europe/Warsaw");
  });

  it("POST /organization/update with only a timezone does not change it", async () => {
    await postToAuth("/organization/update", world.headersA, {
      organizationId: world.orgA.id,
      data: { timezone: "Asia/Tokyo" },
    });

    expect(await storedZone(world.orgA.id)).toBeNull();
  });

  it("an ordinary rename without a timezone still works", async () => {
    const response = await postToAuth("/organization/update", world.headersA, {
      organizationId: world.orgA.id,
      data: { name: "Org A renamed" },
    });

    expect(response.status).toBe(200);
    const row = await prisma.organization.findUniqueOrThrow({
      where: { id: world.orgA.id },
      select: { name: true, timezone: true },
    });
    expect(row).toEqual({ name: "Org A renamed", timezone: null });
  });

  it("with MULTI_ORG on an organization created without a timezone has none", async () => {
    envOverrides.MULTI_ORG = true;

    await auth.api.createOrganization({
      headers: world.headersA,
      body: { name: "Org E", slug: "org-e" },
    });

    const created = await prisma.organization.findUniqueOrThrow({
      where: { slug: "org-e" },
      select: { timezone: true },
    });
    expect(created).toEqual({ timezone: null });
  });

  it("auth.api.createOrganization with a timezone creates no organization with that zone", async () => {
    envOverrides.MULTI_ORG = true;

    await settle(() =>
      auth.api.createOrganization({
        headers: world.headersA,
        body: { name: "Org C", slug: "org-c", timezone: "Asia/Tokyo" } as {
          name: string;
          slug: string;
        },
      }),
    );

    const created = await prisma.organization.findMany({
      where: { slug: "org-c" },
      select: { timezone: true },
    });
    expect(created.filter((row) => row.timezone !== null)).toEqual([]);
  });

  it("POST /organization/create with a timezone creates no organization with that zone", async () => {
    envOverrides.MULTI_ORG = true;

    await postToAuth("/organization/create", world.headersA, {
      name: "Org D",
      slug: "org-d",
      timezone: "Asia/Tokyo",
    });

    expect(
      await prisma.organization.count({
        where: { timezone: { not: null } },
      }),
    ).toBe(0);
  });
});
