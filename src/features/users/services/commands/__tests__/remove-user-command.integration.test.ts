import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, domainEvents } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  domainEvents: [] as unknown[],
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
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.removed": {
            id: "probe.removed",
            run: (event: unknown) => {
              domainEvents.push(event);
            },
          },
        },
      },
    ],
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
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

afterAll(() => {
  mailCapture.restore();
});

import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { removeUserCommand } from "../remove-user-command";
import { FAILURES } from "./account-command-fixtures";
import { translationState } from "./users-translations-double";
import { testId } from "@/test/ids";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

type Ids = { id: string };
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

let world: {
  admin: Ids;
  otherAdmin: Ids;
  superadmin: Ids;
  ownerA: Ids;
  ownerB: Ids;
  target: Ids;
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

function remove(headers: Headers, userId: string, confirmation?: unknown) {
  return as(headers, () => removeUserCommand({ userId }, confirmation));
}

async function exists(id: string): Promise<boolean> {
  return (await prisma.user.findUnique({ where: { id } })) !== null;
}

async function roleOf(id: string): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { id } })).role ?? "";
}

async function setRoleOf(id: string, role: string) {
  await prisma.user.update({ where: { id }, data: { role } });
}

async function suspend(userId: string, banExpires: Date | null = null) {
  await prisma.user.update({
    where: { id: userId },
    data: { banned: true, banReason: "earlier reason", banExpires },
  });
}

async function sessionCount(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function waitForBlockedLocks(
  lockType: "advisory" | "transactionid",
  expected: number,
): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<{ waiting: bigint }[]>`
      SELECT count(*) AS waiting FROM pg_locks
      WHERE locktype = ${lockType} AND NOT granted
        AND pid IN (
          SELECT pid FROM pg_stat_activity WHERE datname = current_database()
        )`;
    if (Number(rows[0]?.waiting ?? 0) >= expected) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`expected ${expected} blocked ${lockType} locks`);
}

async function activeAdminCount(): Promise<number> {
  return prisma.user.count({
    where: { role: { in: ["admin", "superadmin"] }, banned: false },
  });
}

beforeEach(async () => {
  vi.restoreAllMocks();
  domainEvents.length = 0;
  translationState.locale = "pl";
  translationState.reject = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const otherAdmin = await createUser({
    email: "admin2@a.example",
    role: "admin",
  });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const ownerA = await createUser({ email: "owner@a.example" });
  const ownerB = await createUser({ email: "owner@b.example" });
  const target = await createUser({ email: "target@b.example" });
  const bystander = await createUser({ email: "bystander@b.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: ownerA.id, role: "owner" },
      { userId: admin.id, role: "member" },
      { userId: otherAdmin.id, role: "member" },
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
    otherAdmin,
    superadmin,
    ownerA,
    ownerB,
    target,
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

describe("users.remove: what the removal deletes on real Postgres", () => {
  it("removes the user, the sessions, the accounts and the memberships, leaves the other members, and emits one event", async () => {
    await createSession({
      userId: world.target.id,
      activeOrganizationId: world.orgB.id,
    });
    await createSession({
      userId: world.target.id,
      activeOrganizationId: null,
    });
    await prisma.account.create({
      data: {
        accountId: world.target.id,
        providerId: "credential",
        userId: world.target.id,
      },
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result).toEqual({
      success: true,
      data: { userId: world.target.id },
    });
    expect(await exists(world.target.id)).toBe(false);
    expect(await sessionCount(world.target.id)).toBe(0);
    expect(
      await prisma.account.count({ where: { userId: world.target.id } }),
    ).toBe(0);
    expect(
      await prisma.member.count({ where: { userId: world.target.id } }),
    ).toBe(0);
    expect(
      await prisma.member.count({ where: { organizationId: world.orgB.id } }),
    ).toBe(2);
    expect(await exists(world.bystander.id)).toBe(true);
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.removed",
        scope: "user",
        organizationId: null,
        actorUserId: world.admin.id,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: world.target.id },
      },
    ]);
  });

  it("deletes the invitations the user sent, pending ones included, and keeps the invitations sent by others", async () => {
    const expiresAt = new Date("2999-01-01T00:00:00.000Z");
    await createInvitation({
      organizationId: world.orgB.id,
      inviterId: world.target.id,
      email: "pending@x.example",
      status: "pending",
      expiresAt,
    });
    await createInvitation({
      organizationId: world.orgB.id,
      inviterId: world.target.id,
      email: "accepted@x.example",
      status: "accepted",
      expiresAt,
    });
    await createInvitation({
      organizationId: world.orgB.id,
      inviterId: world.ownerB.id,
      email: "target@b.example",
      status: "pending",
      expiresAt,
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result.success).toBe(true);
    const remaining = await prisma.invitation.findMany({
      select: { email: true, inviterId: true },
    });
    expect(remaining).toEqual([
      { email: "target@b.example", inviterId: world.ownerB.id },
    ]);
  });

  it("the sessions of other users are untouched", async () => {
    await createSession({
      userId: world.bystander.id,
      activeOrganizationId: world.orgB.id,
    });

    await remove(world.adminHeaders, world.target.id);

    expect(await sessionCount(world.bystander.id)).toBe(1);
    expect(await sessionCount(world.admin.id)).toBe(1);
  });

  it("a user who belongs to no organization is removable", async () => {
    const loner = await createUser({ email: "loner@x.example" });
    await createSession({ userId: loner.id, activeOrganizationId: null });

    const result = await remove(world.adminHeaders, loner.id);

    expect(result).toEqual({ success: true, data: { userId: loner.id } });
    expect(await exists(loner.id)).toBe(false);
    expect(await sessionCount(loner.id)).toBe(0);
  });

  it.each(["admin,user", "user,admin"])(
    "a user with the stored role %s is removable",
    async (storedRole) => {
      await setRoleOf(world.target.id, storedRole);

      const result = await remove(world.adminHeaders, world.target.id);

      expect(result).toEqual({
        success: true,
        data: { userId: world.target.id },
      });
      expect(await exists(world.target.id)).toBe(false);
    },
  );

  it("a second removal of the same user finds nobody and emits no second event", async () => {
    await remove(world.adminHeaders, world.target.id);

    const second = await remove(world.adminHeaders, world.target.id);

    expect(second).toEqual(FAILURES.userNotFound.pl);
    expect(domainEvents).toHaveLength(1);
  });
});

describe("users.remove: the last active admin on real Postgres", () => {
  it("admins A, B and C active: A removes B", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await createUser({ email: "admin3@a.example", role: "admin" });

    const result = await remove(world.adminHeaders, world.otherAdmin.id);

    expect(result.success).toBe(true);
    expect(await exists(world.otherAdmin.id)).toBe(false);
  });

  it("the only admin removes a plain user: the guard concerns admin targets only", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await setRoleOf(world.otherAdmin.id, "user");

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result.success).toBe(true);
    expect(await exists(world.target.id)).toBe(false);
  });

  it("a superadmin in service mode with the confirmation removes the only other admin: the superadmin counts", async () => {
    await setRoleOf(world.admin.id, "user");

    const result = await remove(
      world.superadminHeaders,
      world.otherAdmin.id,
      confirmationFor(world.orgA.id),
    );

    expect(result.success).toBe(true);
    expect(await exists(world.otherAdmin.id)).toBe(false);
  });

  it("a superadmin removes another superadmin while a third active admin exists", async () => {
    const second = await createUser({
      email: "serwis2@webamigos.example",
      role: "superadmin",
    });

    const result = await remove(
      world.superadminHeaders,
      second.id,
      confirmationFor(world.orgA.id),
    );

    expect(result.success).toBe(true);
    expect(await exists(second.id)).toBe(false);
    expect(await exists(world.superadmin.id)).toBe(true);
  });

  describe("which accounts count as the remaining active admins", () => {
    async function removeOtherAdmin() {
      return remove(world.adminHeaders, world.otherAdmin.id);
    }

    async function expectRefusedAndKept() {
      expect(await removeOtherAdmin()).toEqual(FAILURES.lastAdmin.pl);
      expect(await exists(world.otherAdmin.id)).toBe(true);
      expect(domainEvents).toEqual([]);
    }

    async function expectRemoved() {
      expect((await removeOtherAdmin()).success).toBe(true);
      expect(await exists(world.otherAdmin.id)).toBe(false);
    }

    it("the acting admin suspended without expiry and nobody else active: refused", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await suspend(world.admin.id);

      await expectRefusedAndKept();
    });

    it("the acting admin suspended until the future: not counted, refused", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await suspend(world.admin.id, new Date("2999-01-01T00:00:00.000Z"));

      await expectRefusedAndKept();
    });

    it("the acting admin whose timed ban already lapsed counts as active: allowed", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await suspend(world.admin.id, new Date("2020-01-01T00:00:00.000Z"));

      await expectRemoved();
    });

    it("the acting admin with a null banned flag counts as active: allowed", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await prisma.user.update({
        where: { id: world.admin.id },
        data: { banned: null },
      });

      await expectRemoved();
    });

    it("a plain user is not a replacement", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await suspend(world.admin.id);

      await expectRefusedAndKept();
    });

    it("an active superadmin is a replacement even when the acting admin is suspended", async () => {
      await suspend(world.admin.id);

      await expectRemoved();
    });

    it("a suspended superadmin and a suspended acting admin leave nobody: refused", async () => {
      await suspend(world.superadmin.id);
      await suspend(world.admin.id);

      await expectRefusedAndKept();
    });

    it.each(["user,admin", "admin,user", "admin,superadmin"])(
      "an active account with the mixed stored role %s is not a replacement",
      async (role) => {
        await setRoleOf(world.superadmin.id, "user");
        await suspend(world.admin.id);
        const mixed = await createUser({ email: "mixed@a.example" });
        await setRoleOf(mixed.id, role);

        await expectRefusedAndKept();
      },
    );

    it("a mixed account around does not matter while the acting real admin counts", async () => {
      await setRoleOf(world.superadmin.id, "user");
      const mixed = await createUser({ email: "mixed2@a.example" });
      await setRoleOf(mixed.id, "user,admin");

      await expectRemoved();
    });
  });

  describe("concurrency", () => {
    const ADMIN_SET_LOCK_KEY = 8_204_117_302;
    const ROUND_LOCALES = [
      "pl",
      "en",
      "pl",
      "en",
      "pl",
      "en",
      "pl",
      "en",
    ] as const;

    async function holdAdminSetLock() {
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
      return {
        release: async () => {
          release();
          await holder;
        },
      };
    }

    it("two admins who are the only active admins removing each other at once: exactly one wins, one event, one active admin remains", async () => {
      await setRoleOf(world.superadmin.id, "user");
      let first = world.admin;
      let second = world.otherAdmin;
      for (let round = 0; round < 8; round += 1) {
        const locale = ROUND_LOCALES[round] ?? "pl";
        translationState.locale = locale;
        domainEvents.length = 0;
        if (round > 0) {
          first = await createUser({
            email: `round${round}-a@a.example`,
            role: "admin",
          });
          second = await createUser({
            email: `round${round}-b@a.example`,
            role: "admin",
          });
          await prisma.member.createMany({
            data: [
              {
                userId: first.id,
                organizationId: world.orgA.id,
                role: "member",
              },
              {
                userId: second.id,
                organizationId: world.orgA.id,
                role: "member",
              },
            ],
          });
        }
        const headersOfFirst = await headersFor(first.id, world.orgA.id);
        const headersOfSecond = await headersFor(second.id, world.orgA.id);

        const [firstRemovesSecond, secondRemovesFirst] = await Promise.all([
          remove(headersOfFirst, second.id),
          remove(headersOfSecond, first.id),
        ]);

        const results = [firstRemovesSecond, secondRemovesFirst];
        expect(results.filter((result) => result.success)).toHaveLength(1);
        const loser = results.find((result) => !result.success);
        expect([
          FAILURES.lastAdmin[locale],
          FAILURES.denied[locale],
          FAILURES.userNotFound[locale],
          FAILURES.removeFailed[locale],
        ]).toContainEqual(loser);
        expect(domainEvents).toHaveLength(1);
        const survivors = [
          (await exists(first.id)) ? first.id : null,
          (await exists(second.id)) ? second.id : null,
        ].filter((id) => id !== null);
        expect(survivors).toHaveLength(1);
        expect(await exists(second.id)).toBe(!firstRemovesSecond.success);
        expect(await exists(first.id)).toBe(!secondRemovesFirst.success);
        expect(await activeAdminCount()).toBe(1);
        await prisma.user.deleteMany({
          where: { id: { in: [first.id, second.id] } },
        });
      }
    });

    it("both removals wait while another transaction holds the admin set lock, then exactly one wins with the last admin refusal for the other", async () => {
      await setRoleOf(world.superadmin.id, "user");
      const headersOfA = await headersFor(world.admin.id, world.orgA.id);
      const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);
      const lock = await holdAdminSetLock();

      const racing = Promise.all([
        remove(headersOfA, world.otherAdmin.id),
        remove(headersOfB, world.admin.id),
      ]);
      await waitForBlockedLocks("advisory", 2);
      const stillThereWhileHeld = [
        await exists(world.admin.id),
        await exists(world.otherAdmin.id),
      ];
      await lock.release();
      const results = await racing;

      expect(stillThereWhileHeld).toEqual([true, true]);
      expect(results.filter((result) => result.success)).toHaveLength(1);
      expect(results.find((result) => !result.success)).toEqual(
        FAILURES.lastAdmin.pl,
      );
      expect(domainEvents).toHaveLength(1);
      expect(await activeAdminCount()).toBe(1);
    });

    it("a removal racing a suspension of the other last admin: at most one lands and an active admin remains", async () => {
      await setRoleOf(world.superadmin.id, "user");
      const headersOfA = await headersFor(world.admin.id, world.orgA.id);
      const headersOfB = await headersFor(world.otherAdmin.id, world.orgA.id);
      const lock = await holdAdminSetLock();

      const racing = Promise.all([
        remove(headersOfA, world.otherAdmin.id),
        as(headersOfB, async () => {
          const { banUserCommand } = await import("../ban-user-command");
          return banUserCommand({ userId: world.admin.id, reason: "race" });
        }),
      ]);
      await waitForBlockedLocks("advisory", 2);
      await lock.release();
      const [removal, suspension] = await racing;

      expect([removal.success, suspension.success]).not.toEqual([true, true]);
      expect(await activeAdminCount()).toBeGreaterThanOrEqual(1);
    });

    it("the target promoted to superadmin while the removal waits for the lock: the remove failure and the user intact", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await setRoleOf(world.target.id, "admin");
      const lock = await holdAdminSetLock();

      const removal = remove(world.adminHeaders, world.target.id);
      await waitForBlockedLocks("advisory", 1);
      await setRoleOf(world.target.id, "superadmin");
      await lock.release();
      const result = await removal;

      expect(result).toEqual(FAILURES.removeFailed.pl);
      expect(await roleOf(world.target.id)).toBe("superadmin");
      expect(domainEvents).toEqual([]);
    });

    it("the target deleted by a parallel removal while this one waits for the lock: the remove failure and no second event", async () => {
      await setRoleOf(world.superadmin.id, "user");
      await setRoleOf(world.target.id, "admin");
      const lock = await holdAdminSetLock();

      const removal = remove(world.adminHeaders, world.target.id);
      await waitForBlockedLocks("advisory", 1);
      await prisma.user.delete({ where: { id: world.target.id } });
      await lock.release();
      const result = await removal;

      expect(result).toEqual(FAILURES.removeFailed.pl);
      expect(domainEvents).toEqual([]);
    });
  });
});

describe("users.remove: the last owner on real Postgres", () => {
  async function ownedAlone(name: string, createdAt: string) {
    return createOrganization({
      name,
      createdAt: new Date(createdAt),
      members: [{ userId: world.target.id, role: "owner" }],
    });
  }

  it.each(["pl", "en"] as const)(
    "the only owner of an organization is refused under %s: the user and the sessions stay, no event",
    async (locale) => {
      translationState.locale = locale;
      await ownedAlone("Org C", "2026-03-01T00:00:00.000Z");
      await createSession({
        userId: world.target.id,
        activeOrganizationId: world.orgB.id,
      });
      await createSession({
        userId: world.target.id,
        activeOrganizationId: null,
      });

      const result = await remove(world.adminHeaders, world.target.id);

      expect(result).toEqual(FAILURES.lastOwner[locale]);
      expect(await exists(world.target.id)).toBe(true);
      expect(await sessionCount(world.target.id)).toBe(2);
      expect(
        await prisma.member.count({ where: { userId: world.target.id } }),
      ).toBe(2);
      expect(domainEvents).toEqual([]);
    },
  );

  it("the refusal text is the literal of the spec in Polish", async () => {
    await ownedAlone("Org C", "2026-03-01T00:00:00.000Z");

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result).toEqual({
      success: false,
      code: "users.last-owner",
      error:
        "Nie możesz usunąć jedynego właściciela organizacji. Przekaż własność lub usuń organizację",
    });
  });

  it("an owner together with another owner is removed and the other owner keeps the organization", async () => {
    const shared = await createOrganization({
      name: "Org D",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [
        { userId: world.target.id, role: "owner" },
        { userId: world.bystander.id, role: "owner" },
      ],
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result.success).toBe(true);
    expect(await exists(world.target.id)).toBe(false);
    expect(
      await prisma.member.findMany({
        where: { organizationId: shared.id },
        select: { userId: true, role: true },
      }),
    ).toEqual([{ userId: world.bystander.id, role: "owner" }]);
  });

  it("an admin member next to the sole owner does not count as an owner", async () => {
    await createOrganization({
      name: "Org E",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [
        { userId: world.target.id, role: "owner" },
        { userId: world.bystander.id, role: "admin" },
      ],
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result).toEqual(FAILURES.lastOwner.pl);
    expect(await exists(world.target.id)).toBe(true);
  });

  it.each([
    [
      "the sole ownership is in the older organization",
      "2026-03-01",
      "2026-04-01",
    ],
    [
      "the sole ownership is in the newer organization",
      "2026-04-01",
      "2026-03-01",
    ],
  ])(
    "an organization with other owners does not hide one without: %s",
    async (_label, sharedCreatedAt, soleCreatedAt) => {
      await createOrganization({
        name: "Org Shared",
        createdAt: new Date(`${sharedCreatedAt}T00:00:00.000Z`),
        members: [
          { userId: world.target.id, role: "owner" },
          { userId: world.bystander.id, role: "owner" },
        ],
      });
      await createOrganization({
        name: "Org Sole",
        createdAt: new Date(`${soleCreatedAt}T00:00:00.000Z`),
        members: [{ userId: world.target.id, role: "owner" }],
      });

      const result = await remove(world.adminHeaders, world.target.id);

      expect(result).toEqual(FAILURES.lastOwner.pl);
      expect(await exists(world.target.id)).toBe(true);
    },
  );

  it("another user's sole ownership of an organization does not block removing a user who co-owns a different one", async () => {
    await createOrganization({
      name: "Org Shared",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [
        { userId: world.target.id, role: "owner" },
        { userId: world.bystander.id, role: "owner" },
      ],
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result.success).toBe(true);
    expect(await exists(world.target.id)).toBe(false);
    expect(await exists(world.ownerA.id)).toBe(true);
    expect(await exists(world.ownerB.id)).toBe(true);
  });

  describe.each([
    [
      "demoted to member",
      (tx: Tx, memberId: string) =>
        tx.member.update({ where: { id: memberId }, data: { role: "member" } }),
    ],
    [
      "removed from the organization",
      (tx: Tx, memberId: string) =>
        tx.member.delete({ where: { id: memberId } }),
    ],
  ])("the other owner concurrently %s", (_label, change) => {
    it("the removal waits for the row lock of the other owner, then sees the change and refuses as last owner: the organization keeps an owner", async () => {
      const shared = await createOrganization({
        name: "Org Race",
        createdAt: new Date("2026-03-01T00:00:00.000Z"),
        members: [
          { userId: world.target.id, role: "owner" },
          { userId: world.bystander.id, role: "owner" },
        ],
      });
      const otherOwner = await prisma.member.findFirstOrThrow({
        where: { organizationId: shared.id, userId: world.bystander.id },
      });
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let locked: () => void = () => undefined;
      const lockTaken = new Promise<void>((resolve) => {
        locked = resolve;
      });
      const holder = prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM members WHERE id = ${otherOwner.id} FOR UPDATE`;
          locked();
          await gate;
          await change(tx, otherOwner.id);
        },
        { timeout: 30_000, maxWait: 30_000 },
      );
      await lockTaken;

      const removal = remove(world.adminHeaders, world.target.id);
      try {
        await waitForBlockedLocks("transactionid", 1);
      } finally {
        release();
        await holder;
      }
      const result = await removal;

      expect(result).toEqual(FAILURES.lastOwner.pl);
      expect(await exists(world.target.id)).toBe(true);
      expect(
        await prisma.member.count({
          where: { organizationId: shared.id, role: "owner" },
        }),
      ).toBe(1);
      expect(domainEvents).toEqual([]);
    });
  });

  it("the sole owner who is also the last admin gets the last admin refusal", async () => {
    await setRoleOf(world.superadmin.id, "user");
    await prisma.member.deleteMany({ where: { userId: world.otherAdmin.id } });
    await createOrganization({
      name: "Org F",
      createdAt: new Date("2026-03-01T00:00:00.000Z"),
      members: [{ userId: world.otherAdmin.id, role: "owner" }],
    });
    await suspend(world.admin.id);

    const result = await remove(world.adminHeaders, world.otherAdmin.id);

    expect(result).toEqual(FAILURES.lastAdmin.pl);
    expect(await exists(world.otherAdmin.id)).toBe(true);
  });
});

describe("users.remove: negative cases on real Postgres", () => {
  it("removing oneself is refused as self and the user stays", async () => {
    const result = await remove(world.adminHeaders, world.admin.id);

    expect(result).toEqual(FAILURES.self.pl);
    expect(await exists(world.admin.id)).toBe(true);
  });

  it("a superadmin removing themselves is refused as self", async () => {
    const result = await remove(
      world.superadminHeaders,
      world.superadmin.id,
      confirmationFor(world.orgA.id),
    );

    expect(result).toEqual(FAILURES.self.pl);
    expect(await exists(world.superadmin.id)).toBe(true);
  });

  it("an admin removing a superadmin is refused and the superadmin stays", async () => {
    const result = await remove(world.adminHeaders, world.superadmin.id);

    expect(result).toEqual(FAILURES.superadminTarget.pl);
    expect(await exists(world.superadmin.id)).toBe(true);
  });

  it.each(["user,superadmin", "admin,superadmin"])(
    "an admin removing an account with the stored role %s is refused and the account stays",
    async (role) => {
      await setRoleOf(world.target.id, role);

      const result = await remove(world.adminHeaders, world.target.id);

      expect(result).toEqual(FAILURES.superadminTarget.pl);
      expect(await exists(world.target.id)).toBe(true);
    },
  );

  it("a user without a global admin role is denied and the target stays", async () => {
    const result = await remove(world.ownerBHeaders, world.target.id);

    expect(result).toEqual(FAILURES.denied.pl);
    expect(await exists(world.target.id)).toBe(true);
  });

  it("a request without a session fails and the target stays", async () => {
    const result = await as(new Headers(), () =>
      removeUserCommand({ userId: world.target.id }),
    );

    expect(result.success).toBe(false);
    expect(await exists(world.target.id)).toBe(true);
  });

  it("a superadmin in service mode without the confirmation is refused and the target stays", async () => {
    const result = await remove(world.superadminHeaders, world.target.id);

    expect(result).toEqual({
      success: false,
      code: "core.service-mode-confirmation-required",
      error: "Potwierdź zmianę w trybie serwisowym",
    });
    expect(await exists(world.target.id)).toBe(true);
  });

  it("an impersonating session is refused and the target stays", async () => {
    await prisma.session.updateMany({
      where: { userId: world.admin.id },
      data: { impersonatedBy: world.superadmin.id },
    });

    const result = await remove(world.adminHeaders, world.target.id);

    expect(result).toEqual(FAILURES.impersonating.pl);
    expect(await exists(world.target.id)).toBe(true);
  });

  it("an unknown user id is reported as not found", async () => {
    const result = await remove(world.adminHeaders, testId("ghost-id"));

    expect(result).toEqual(FAILURES.userNotFound.pl);
  });

  it("an empty user id is invalid input and nobody is removed", async () => {
    const result = await remove(world.adminHeaders, "");

    expect(result).toEqual(FAILURES.invalidInput.pl);
    expect(await prisma.user.count()).toBe(7);
  });
});
