import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  referer: { value: "http://localhost:3000/pl/admin/users" },
  session: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("../enabled", () => ({ isDevtoolsEnabled: () => true }));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ referer: mocks.referer.value })),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "pl") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { devtoolsGuardState } from "../guard-state";

const NOW = new Date("2026-12-11T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

type Seeded = { id: string; email: string };

let orgA: { id: string };
let orgB: { id: string };
let alice: Seeded;
let bob: Seeded;
let seeded: Seeded[];

async function seedUser(
  email: string,
  role: "user" | "admin" | "superadmin",
  ban: { banned: boolean | null; banExpires: Date | null } = {
    banned: false,
    banExpires: null,
  },
): Promise<Seeded> {
  const user = await createUser({ email, role });
  await prisma.user.update({ where: { id: user.id }, data: ban });
  seeded.push(user);
  return user;
}

async function signInAs(
  user: Seeded,
  organization: { id: string },
  role: string,
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  mocks.session.value = {
    user: { id: user.id, role },
    session: { id: session.id, activeOrganizationId: organization.id },
  };
}

beforeEach(async () => {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => mocks.session.value) as never,
  );
  await resetDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.session.value = null;
  mocks.referer.value = "http://localhost:3000/pl/admin/users";
  seeded = [];
  alice = await seedUser("alice@a.example", "admin");
  bob = await seedUser("bob@b.example", "admin");
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: alice.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("devtoolsGuardState on a real database", () => {
  it("reports an active admin on /pl/admin/users with two active admins", async () => {
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toStrictEqual({
      success: true,
      data: {
        suspended: false,
        banExpires: null,
        sessionGate: { authoritative: false, path: "/admin/users" },
        activeAdmins: 2,
        isLastActiveAdmin: false,
      },
    });
  });

  it("flags the only active admin as the last one", async () => {
    await prisma.user.update({ where: { id: bob.id }, data: { role: "user" } });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { activeAdmins: 1, isLastActiveAdmin: true },
    });
  });

  it("does not flag the last admin when three admins are active", async () => {
    await seedUser("carol@a.example", "admin");
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { activeAdmins: 3, isLastActiveAdmin: false },
    });
  });

  it("does not flag a plain user as the last active admin when one admin remains", async () => {
    const dave = await seedUser("dave@a.example", "user");
    await prisma.member.create({
      data: { organizationId: orgA.id, userId: dave.id, role: "member" },
    });
    await prisma.user.update({ where: { id: bob.id }, data: { role: "user" } });
    await signInAs(dave, orgA, "user");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { activeAdmins: 1, isLastActiveAdmin: false },
    });
  });

  it("does not count a suspended admin without an end date", async () => {
    await seedUser("erin@a.example", "admin", {
      banned: true,
      banExpires: null,
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 2 } });
  });

  it("does not count an admin whose ban ends in the future", async () => {
    await seedUser("gina@a.example", "admin", {
      banned: true,
      banExpires: new Date(NOW.getTime() + DAY_MS),
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 2 } });
  });

  it("counts an admin whose ban expired yesterday", async () => {
    await seedUser("frank@a.example", "admin", {
      banned: true,
      banExpires: new Date(NOW.getTime() - DAY_MS),
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 3 } });
  });

  it("counts an admin whose ban expired one millisecond ago", async () => {
    await seedUser("ivan@a.example", "admin", {
      banned: true,
      banExpires: new Date(NOW.getTime() - 1),
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 3 } });
  });

  it("treats a ban that ends exactly now as still suspended for other admins", async () => {
    await seedUser("jack@a.example", "admin", {
      banned: true,
      banExpires: new Date(NOW.getTime()),
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 2 } });
  });

  it("counts an admin with a future banExpires who is not banned", async () => {
    await seedUser("hank@a.example", "admin", {
      banned: false,
      banExpires: new Date(NOW.getTime() + DAY_MS),
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 3 } });
  });

  it("counts superadmins and ignores plain users, whatever their organization role", async () => {
    await seedUser("root@a.example", "superadmin");
    await seedUser("zoe@a.example", "user");
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 3 } });
  });

  it("reports the current user as suspended when the ban ends exactly now", async () => {
    await prisma.user.update({
      where: { id: alice.id },
      data: { banned: true, banExpires: new Date(NOW.getTime()) },
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: {
        suspended: true,
        banExpires: "2026-12-11T12:00:00.000Z",
        activeAdmins: 1,
        isLastActiveAdmin: false,
      },
    });
  });

  it("reports the current user as not suspended when the ban expired a millisecond ago", async () => {
    await prisma.user.update({
      where: { id: alice.id },
      data: { banned: true, banExpires: new Date(NOW.getTime() - 1) },
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { suspended: false, activeAdmins: 2 },
    });
  });

  it("reports a suspension without an end date", async () => {
    await prisma.user.update({
      where: { id: alice.id },
      data: { banned: true, banExpires: null },
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { suspended: true, banExpires: null, activeAdmins: 1 },
    });
  });

  it("reports the end of a future suspension as an ISO string", async () => {
    await prisma.user.update({
      where: { id: alice.id },
      data: { banned: true, banExpires: new Date("2026-12-20T10:00:00.000Z") },
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({
      success: true,
      data: { suspended: true, banExpires: "2026-12-20T10:00:00.000Z" },
    });
  });

  it.each([
    ["http://localhost:3000/dashboard", "/dashboard", false],
    ["http://localhost:3000/pl/dashboard", "/dashboard", false],
    ["http://localhost:3000/en/dashboard", "/dashboard", false],
    [
      "http://localhost:3000/pl/organization/settings",
      "/organization/settings",
      true,
    ],
    [
      "http://localhost:3000/en/organization/settings",
      "/organization/settings",
      true,
    ],
    [
      "http://localhost:3000/organization/settings",
      "/organization/settings",
      true,
    ],
    ["http://localhost:3000/en/update-user", "/update-user", true],
    ["http://localhost:3000/pl/list-accounts", "/list-accounts", true],
    ["http://localhost:3000/pl/admin/users?page=2", "/admin/users", false],
    [
      "http://localhost:3000/plans/organization/x",
      "/plans/organization/x",
      false,
    ],
  ])(
    "derives the session gate from the page %s",
    async (referer, path, authoritative) => {
      mocks.referer.value = referer;
      await signInAs(alice, orgA, "admin");

      const result = await devtoolsGuardState();

      expect(result).toMatchObject({
        success: true,
        data: { sessionGate: { authoritative, path } },
      });
    },
  );

  it("returns the same literal from either organization and exposes nothing about other users", async () => {
    await signInAs(alice, orgA, "admin");
    const fromOrgA = await devtoolsGuardState();
    await signInAs(bob, orgB, "admin");
    const fromOrgB = await devtoolsGuardState();

    const expected =
      '{"success":true,"data":{"suspended":false,"banExpires":null,"sessionGate":{"authoritative":false,"path":"/admin/users"},"activeAdmins":2,"isLastActiveAdmin":false}}';
    expect(JSON.stringify(fromOrgA)).toBe(expected);
    expect(JSON.stringify(fromOrgB)).toBe(expected);
    for (const other of seeded) {
      expect(JSON.stringify(fromOrgA)).not.toContain(other.email);
      expect(JSON.stringify(fromOrgA)).not.toContain(other.id);
    }
    expect(JSON.stringify(fromOrgA)).not.toContain("bob");
    expect(JSON.stringify(fromOrgA)).not.toContain("Org B");
  });

  it("does not change the counts when another organization has more admins", async () => {
    const mallory = await seedUser("mallory@b.example", "admin");
    await prisma.member.create({
      data: { organizationId: orgB.id, userId: mallory.id, role: "admin" },
    });
    await signInAs(alice, orgA, "admin");

    const result = await devtoolsGuardState();

    expect(result).toMatchObject({ success: true, data: { activeAdmins: 3 } });
  });

  it("refuses a superadmin in service mode without a confirmation", async () => {
    const root = await seedUser("root@x.example", "superadmin");
    await signInAs(root, orgB, "superadmin");

    const result = await devtoolsGuardState();

    expect(result).toStrictEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "core.service-mode-confirmation-required",
    });
  });

  it("answers a superadmin in service mode who confirms the active organization", async () => {
    const root = await seedUser("root@x.example", "superadmin");
    await signInAs(root, orgB, "superadmin");

    const result = await devtoolsGuardState({
      serviceModeConfirmed: true,
      organizationId: orgB.id,
    });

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
  });
});
