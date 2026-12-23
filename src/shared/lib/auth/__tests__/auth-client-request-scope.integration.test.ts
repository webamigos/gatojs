import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const SIX_DAYS_MS = 6 * 24 * 60 * 60 * 1000;

let world: {
  both: { id: string };
  onlyB: { id: string };
  orgA: { id: string };
  orgB: { id: string };
};

async function signedIn(userId: string, organizationId: string) {
  const { id } = await createSession({
    userId,
    activeOrganizationId: organizationId,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return { id, headers: new Headers({ cookie: cookie.split(";")[0] ?? "" }) };
}

function inA<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestOrganization({ organizationId: world.orgA.id }, fn);
}

beforeEach(async () => {
  await resetDatabase();
  const both = await createUser({ email: "both@example.com" });
  const onlyB = await createUser({ email: "only-b@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: both.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: both.id, role: "member" },
      { userId: onlyB.id, role: "owner" },
    ],
  });
  world = { both, onlyB, orgA, orgB };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("better-auth inside the request scope of A", () => {
  it("refreshes a session that is older than updateAge", async () => {
    const { id, headers } = await signedIn(world.both.id, world.orgA.id);

    const session = await inA(() => auth.api.getSession({ headers }));

    expect(session?.user.id).toBe(world.both.id);
    const { expiresAt } = await prisma.session.findUniqueOrThrow({
      where: { id },
      select: { expiresAt: true },
    });
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(SIX_DAYS_MS);
  });

  it("finds the membership of a user who is only in B", async () => {
    const { adapter } = await auth.$context;

    const member = await inA(() =>
      adapter.findOne<{ organizationId: string; role: string }>({
        model: "member",
        where: [{ field: "userId", value: world.onlyB.id }],
      }),
    );

    expect(member).toMatchObject({
      organizationId: world.orgB.id,
      role: "owner",
    });
  });

  it("lists both organizations of a user", async () => {
    const { headers } = await signedIn(world.both.id, world.orgA.id);

    const organizations = await inA(() =>
      auth.api.listOrganizations({ headers }),
    );

    expect(organizations.map(({ name }) => name).sort()).toEqual([
      "Org A",
      "Org B",
    ]);
  });
});
