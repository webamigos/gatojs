import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("./users-translations-double")).nextIntlServerDouble,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { auth } from "@/shared/lib/auth";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { banUserCommand } from "../ban-user-command";
import { setUserRoleCommand } from "../set-user-role-command";
import { FAILURES } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";

type Ids = { id: string };

let world: {
  admin: Ids;
  superadmin: Ids;
  ownerB: Ids;
  target: Ids;
  otherAdmin: Ids;
  bystander: Ids;
  orgA: Ids;
  orgB: Ids;
  adminHeaders: Headers;
  superadminHeaders: Headers;
  ownerBHeaders: Headers;
};

async function headersFor(
  userId: string,
  activeOrganizationId: string,
): Promise<Headers> {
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
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
}

function confirmationFor(organizationId: string) {
  return { serviceModeConfirmed: true, organizationId };
}

async function userRow(id: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id },
    select: { banned: true, banReason: true, banExpires: true, role: true },
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ownerB = await createUser({ email: "owner@b.example" });
  const target = await createUser({ email: "target@b.example" });
  const otherAdmin = await createUser({
    email: "admin2@a.example",
    role: "admin",
  });
  const bystander = await createUser({ email: "bystander@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: otherAdmin.id, role: "admin" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: ownerB.id, role: "owner" },
      { userId: target.id, role: "member" },
      { userId: bystander.id, role: "member" },
    ],
  });
  world = {
    admin,
    superadmin,
    ownerB,
    target,
    otherAdmin,
    bystander,
    orgA,
    orgB,
    adminHeaders: await headersFor(admin.id, orgA.id),
    superadminHeaders: await headersFor(superadmin.id, orgA.id),
    ownerBHeaders: await headersFor(ownerB.id, orgB.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

const ROUND_LOCALES = ["pl", "en", "pl", "en", "pl", "en", "pl", "en"] as const;
const NOW_FUTURE = new Date("2999-01-01T00:00:00.000Z");
const PAST = new Date("2020-01-01T00:00:00.000Z");

async function roleOf(id: string): Promise<string> {
  return (await userRow(id)).role as string;
}

async function setRoleOf(id: string, role: string) {
  await prisma.user.update({ where: { id }, data: { role } });
}

function setRole(
  headers: Headers,
  userId: string,
  role: string,
  confirmation?: unknown,
) {
  return as(headers, () => setUserRoleCommand({ userId, role }, confirmation));
}

describe("users.set-role: concurrency on real Postgres", () => {
  it("two admins who are the only active admins demoting each other at once: exactly one wins, the other gets the last admin refusal, one admin remains", async () => {
    await setRoleOf(world.superadmin.id, "user");
    for (let round = 0; round < 8; round += 1) {
      const locale = ROUND_LOCALES[round] ?? "pl";
      translationState.locale = locale;
      await setRoleOf(world.admin.id, "admin");
      await setRoleOf(world.otherAdmin.id, "admin");
      const headersOfA = await headersFor(world.admin.id, world.orgA.id);
      const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);

      const settled = await Promise.allSettled([
        setRole(headersOfA, world.otherAdmin.id, "user"),
        setRole(headersOfB, world.admin.id, "user"),
      ]);

      const winners = settled.filter(
        (outcome) => outcome.status === "fulfilled" && outcome.value.success,
      );
      expect(winners).toHaveLength(1);
      const [aOutcome, bOutcome] = settled;
      const loser = settled.find((outcome) => !winners.includes(outcome));
      // WHY: the winner purges the loser session mid-request, so the loser may
      // redirect to sign-in or fail inside the auth session lookup (generic code).
      if (loser?.status === "rejected") {
        expect(loser.reason).toMatchObject({
          digest: "NEXT_REDIRECT;replace;/sign-in;307;",
        });
      } else {
        expect([
          FAILURES.lastAdmin[locale],
          FAILURES.denied[locale],
          FAILURES.setRoleFailed[locale],
        ]).toContainEqual(loser?.value);
      }
      const roles = [
        await roleOf(world.admin.id),
        await roleOf(world.otherAdmin.id),
      ];
      expect(roles.filter((role) => role === "admin")).toHaveLength(1);
      expect(roles.filter((role) => role === "user")).toHaveLength(1);
      expect(await roleOf(world.otherAdmin.id)).toBe(
        winners.includes(aOutcome) ? "user" : "admin",
      );
      expect(await roleOf(world.admin.id)).toBe(
        winners.includes(bOutcome) ? "user" : "admin",
      );
    }
  });

  it("a demotion racing a suspension of the same last admin: at most one of them lands and an active admin remains", async () => {
    await setRoleOf(world.superadmin.id, "user");
    for (let round = 0; round < 8; round += 1) {
      await setRoleOf(world.admin.id, "admin");
      await setRoleOf(world.otherAdmin.id, "admin");
      await prisma.user.updateMany({
        where: { id: { in: [world.admin.id, world.otherAdmin.id] } },
        data: { banned: false, banReason: null, banExpires: null },
      });
      const headersOfA = await headersFor(world.admin.id, world.orgA.id);
      const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);

      const settled = await Promise.allSettled([
        setRole(headersOfA, world.otherAdmin.id, "user"),
        as(headersOfB, () =>
          banUserCommand({ userId: world.admin.id, reason: "race" }),
        ),
      ]);

      const landed = settled.filter(
        (outcome) => outcome.status === "fulfilled" && outcome.value.success,
      );
      expect(landed.length).toBeLessThanOrEqual(1);
      for (const outcome of settled) {
        if (outcome.status === "rejected") {
          expect(outcome.reason).toMatchObject({
            digest: "NEXT_REDIRECT;replace;/sign-in;307;",
          });
        }
      }
      const activeAdmins = await prisma.user.count({
        where: { role: "admin", banned: false },
      });
      expect(activeAdmins).toBe(1);
    }
  });
});

describe("users.set-role: the admin set lock", () => {
  const ADMIN_SET_LOCK_KEY = 8_204_117_302;
  const HOLD_MILLISECONDS = 1500;

  it("both demotions wait while another transaction holds the admin set lock, then exactly one wins", async () => {
    await setRoleOf(world.superadmin.id, "user");
    const headersOfA = await headersFor(world.admin.id, world.orgA.id);
    const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let lockHeld: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      lockHeld = resolve;
    });
    const holder = prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_SET_LOCK_KEY})`;
        lockHeld();
        await gate;
      },
      { timeout: 30_000, maxWait: 30_000 },
    );
    await held;

    const racing = Promise.all([
      setRole(headersOfA, world.otherAdmin.id, "user"),
      setRole(headersOfB, world.admin.id, "user"),
    ]);
    await new Promise((resolve) => setTimeout(resolve, HOLD_MILLISECONDS));
    const rolesWhileHeld = [
      await roleOf(world.admin.id),
      await roleOf(world.otherAdmin.id),
    ];
    release();
    await holder;
    const results = await racing;

    expect(rolesWhileHeld).toEqual(["admin", "admin"]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    const roles = [
      await roleOf(world.admin.id),
      await roleOf(world.otherAdmin.id),
    ];
    expect(roles.filter((role) => role === "admin")).toHaveLength(1);
  });
});

describe("users.set-role: results and stored roles on real Postgres", () => {
  it("admins A, B and C active: A demotes B, the result is the role and B is stored as user", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await createUser({ email: "admin3@a.example", role: "admin" });

    const result = await setRole(
      world.adminHeaders,
      world.otherAdmin.id,
      "user",
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.otherAdmin.id, role: "user" },
    });
    expect(await roleOf(world.otherAdmin.id)).toBe("user");
  });

  it("the only two admins: an admin to admin change succeeds and stores admin", async () => {
    await setRoleOf(world.superadmin.id, "user");

    const result = await setRole(
      world.adminHeaders,
      world.otherAdmin.id,
      "admin",
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.otherAdmin.id, role: "admin" },
    });
    expect(await roleOf(world.otherAdmin.id)).toBe("admin");
  });

  it("an admin promotes a plain user to admin and the stored role is admin", async () => {
    const result = await setRole(world.adminHeaders, world.target.id, "admin");

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id, role: "admin" },
    });
    expect(await roleOf(world.target.id)).toBe("admin");
  });

  it("the only admin sets a plain user to user: the guard concerns admin targets only", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await setRoleOf(world.otherAdmin.id, "user");

    const result = await setRole(world.adminHeaders, world.target.id, "user");

    expect(result.success).toBe(true);
    expect(await roleOf(world.target.id)).toBe("user");
  });

  it("a superadmin in service mode with the confirmation demotes the only other admin: the superadmin counts as an active admin", async () => {
    await setRoleOf(world.admin.id, "user");

    const result = await setRole(
      world.superadminHeaders,
      world.otherAdmin.id,
      "user",
      confirmationFor(world.orgA.id),
    );

    expect(result.success).toBe(true);
    expect(await roleOf(world.otherAdmin.id)).toBe("user");
  });

  it("a superadmin grants the superadmin role to a plain user and it is stored", async () => {
    const result = await setRole(
      world.superadminHeaders,
      world.target.id,
      "superadmin",
      confirmationFor(world.orgA.id),
    );

    expect(result.success).toBe(true);
    expect(await roleOf(world.target.id)).toBe("superadmin");
  });
});

describe("users.set-role: which accounts count as the remaining active admins", () => {
  async function suspend(
    userId: string,
    banExpires: Date | null = null,
  ): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: true, banReason: "earlier reason", banExpires },
    });
  }

  async function demoteOtherAdmin() {
    return setRole(world.adminHeaders, world.otherAdmin.id, "user");
  }

  async function expectRefusedAndUnchanged() {
    expect(await demoteOtherAdmin()).toEqual(FAILURES.lastAdmin.pl);
    expect(await roleOf(world.otherAdmin.id)).toBe("admin");
  }

  async function expectDemoted() {
    expect((await demoteOtherAdmin()).success).toBe(true);
    expect(await roleOf(world.otherAdmin.id)).toBe("user");
  }

  it("the acting admin suspended without expiry and nobody else active: refused and the target stays admin", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await suspend(world.admin.id);

    await expectRefusedAndUnchanged();
  });

  it("the acting admin suspended until the future: not counted, refused", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await suspend(world.admin.id, NOW_FUTURE);

    await expectRefusedAndUnchanged();
  });

  it("the acting admin whose timed ban already lapsed counts as active: allowed", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await suspend(world.admin.id, PAST);

    await expectDemoted();
  });

  it("the acting admin with a null banned flag counts as active: allowed", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await prisma.user.update({
      where: { id: world.admin.id },
      data: { banned: null },
    });

    await expectDemoted();
  });

  it("a plain user is not a replacement: the only other account is a user and the actor is suspended, refused", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await suspend(world.admin.id);
    await createUser({ email: "plain@a.example", role: "user" });

    await expectRefusedAndUnchanged();
  });

  it("an active superadmin is a replacement even when the acting admin is suspended: allowed", async () => {
    await suspend(world.admin.id);

    await expectDemoted();
  });

  it("a suspended superadmin and a suspended acting admin leave nobody: refused", async () => {
    await suspend(world.superadmin.id);
    await suspend(world.admin.id);

    await expectRefusedAndUnchanged();
  });

  it.each(["user,admin", "admin,user", "admin,superadmin"])(
    "an active account with the mixed stored role %s is not a replacement: demoting the real admin is refused",
    async (role) => {
      await setRoleOf(world.superadmin.id, "user");
      await suspend(world.admin.id);
      const mixed = await createUser({ email: "mixed@a.example" });
      await setRoleOf(mixed.id, role);

      await expectRefusedAndUnchanged();
    },
  );

  it("the acting real admin with a mixed account around: demoting the other real admin is allowed because the actor counts", async () => {
    await setRoleOf(world.superadmin.id, "user");
    const mixed = await createUser({ email: "mixed2@a.example" });
    await setRoleOf(mixed.id, "user,admin");

    await expectDemoted();
  });
});

describe("users.set-role: negative cases on real Postgres", () => {
  it.each(["user,superadmin", "admin,superadmin"])(
    "an admin changing an account with the stored role %s is refused and the stored role stays",
    async (role) => {
      await setRoleOf(world.target.id, role);

      const result = await setRole(world.adminHeaders, world.target.id, "user");

      expect(result).toEqual(FAILURES.superadminTarget.pl);
      expect(await roleOf(world.target.id)).toBe(role);
    },
  );

  it("an admin granting superadmin is refused and the stored role does not change", async () => {
    const result = await setRole(
      world.adminHeaders,
      world.target.id,
      "superadmin",
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(await roleOf(world.target.id)).toBe("user");
  });

  it("an admin changing a superadmin's role is refused and the role stays", async () => {
    const result = await setRole(
      world.adminHeaders,
      world.superadmin.id,
      "user",
    );

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(await roleOf(world.superadmin.id)).toBe("superadmin");
  });

  it("self-demotion is refused as self and the role stays", async () => {
    const result = await setRole(world.adminHeaders, world.admin.id, "user");

    expect(result).toEqual(FAILURES.self.pl);
    expect(await roleOf(world.admin.id)).toBe("admin");
  });

  it("a user without a global admin role is denied and the target role stays", async () => {
    const result = await setRole(world.ownerBHeaders, world.target.id, "admin");

    expect(result).toEqual(FAILURES.denied.pl);
    expect(await roleOf(world.target.id)).toBe("user");
  });

  it("a request without a session fails without a stored change", async () => {
    await expect(
      as(new Headers(), () =>
        setUserRoleCommand({ userId: world.target.id, role: "admin" }),
      ),
    ).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });

    expect(await roleOf(world.target.id)).toBe("user");
  });

  it("a superadmin in service mode without the confirmation is refused and nothing changes", async () => {
    const result = await setRole(
      world.superadminHeaders,
      world.target.id,
      "admin",
    );

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect(await roleOf(world.target.id)).toBe("user");
  });

  it("an unknown user id is reported as not found", async () => {
    const result = await setRole(
      world.adminHeaders,
      testId("ghost-id"),
      "admin",
    );

    expect(result).toEqual(FAILURES.userNotFound.pl);
  });

  it("an invalid role is invalid input and the role stays", async () => {
    const result = await setRole(world.adminHeaders, world.target.id, "owner");

    expect(result).toEqual(FAILURES.invalidInput.pl);
    expect(await roleOf(world.target.id)).toBe("user");
  });
});

async function cachedCookieFor(userId: string, organizationId: string) {
  const sessionHeaders = await headersFor(userId, organizationId);
  const { headers: responseHeaders } = await auth.api.getSession({
    headers: sessionHeaders,
    returnHeaders: true,
  });
  const cacheCookie = responseHeaders
    .getSetCookie()
    .map((line) => line.split(";")[0] ?? "")
    .find((pair) => pair.includes("session_data"));
  if (cacheCookie === undefined) {
    throw new Error("session cache cookie missing");
  }
  return new Headers({
    cookie: `${sessionHeaders.get("cookie") ?? ""}; ${cacheCookie}`,
  });
}

async function sessionCountOf(userId: string) {
  return prisma.session.count({ where: { userId } });
}

describe("users.set-role: a role change revokes the target's sessions on real Postgres", () => {
  it("demoting an admin deletes all of their sessions and leaves other users' sessions", async () => {
    await headersFor(world.otherAdmin.id, world.orgA.id);
    await headersFor(world.otherAdmin.id, world.orgA.id);
    expect(await sessionCountOf(world.otherAdmin.id)).toBe(2);
    expect(await sessionCountOf(world.admin.id)).toBe(1);

    const result = await setRole(
      world.adminHeaders,
      world.otherAdmin.id,
      "user",
    );

    expect(result).toEqual({
      success: true,
      data: { userId: world.otherAdmin.id, role: "user" },
    });
    expect(await sessionCountOf(world.otherAdmin.id)).toBe(0);
    expect(await sessionCountOf(world.admin.id)).toBe(1);
  });

  it("promoting a user also deletes their sessions", async () => {
    await headersFor(world.target.id, world.orgB.id);

    await setRole(world.adminHeaders, world.target.id, "admin");

    expect(await roleOf(world.target.id)).toBe("admin");
    expect(await sessionCountOf(world.target.id)).toBe(0);
  });

  it("a same-role request keeps the target's sessions", async () => {
    await headersFor(world.target.id, world.orgB.id);

    const result = await setRole(world.adminHeaders, world.target.id, "user");

    expect(result.success).toBe(true);
    expect(await sessionCountOf(world.target.id)).toBe(1);
  });

  it("a demoted admin's old cookie, cache cookie included, is rejected by the session gate and no longer passes the admin check", async () => {
    const staleHeaders = await cachedCookieFor(
      world.otherAdmin.id,
      world.orgA.id,
    );
    const admittedBefore = await as(staleHeaders, () => getAdminUserOrNull());
    expect(admittedBefore?.id).toBe(world.otherAdmin.id);

    await setRole(world.adminHeaders, world.otherAdmin.id, "user");

    const gated = await auth.handler(
      new Request("http://localhost:3000/api/auth/list-accounts", {
        headers: staleHeaders,
      }),
    );
    expect(gated.status).toBe(401);
    const admittedAfter = await as(staleHeaders, () =>
      getAdminUserOrNull(),
    ).catch(() => null);
    expect(admittedAfter).toBeNull();
  });

  it("a fresh sign-in after the demotion is not an admin", async () => {
    await setRole(world.adminHeaders, world.otherAdmin.id, "user");
    const freshHeaders = await headersFor(world.otherAdmin.id, world.orgA.id);

    const admitted = await as(freshHeaders, () => getAdminUserOrNull());

    expect(admitted).toBeNull();
  });
});
