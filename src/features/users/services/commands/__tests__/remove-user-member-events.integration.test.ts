import { inspect } from "node:util";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/server-registry.generated", async () =>
  (
    await import("@/features/users/__tests__/member-events-fixture")
  ).memberEventsRegistry(),
);
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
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
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/users/__tests__/member-events-fixture");
  return {
    auth: {
      api: { getSession: async () => currentSession.value },
      options: { secondaryStorage: undefined },
    },
  };
});

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { createSession, createUser } from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  accountOf,
  addMember,
  memberProbe,
  resetMemberWorld,
  signInTo,
  type MemberWorld,
} from "../../../__tests__/member-events-fixture";
import { removeUserCommand } from "../remove-user-command";

const ADMIN_SET_LOCK_KEY = 8_204_117_302;
const ACCOUNT_KEPT = { users: 1, memberships: 2, sessions: 1 };
const ACCOUNT_GONE = { users: 0, memberships: 0, sessions: 0 };

let world: MemberWorld;
let logs: LogCapture;

async function expectNoEventLeft(): Promise<void> {
  expect(await outboxRows()).toEqual([]);
  expect(queuedProbe.inserted).toBe(0);
  expect(queuedProbe.delivered).toEqual([]);
  expect(memberProbe.removedUsers).toEqual([]);
}

async function blockedAdvisoryLocks(): Promise<number> {
  const [row] = await prisma.$queryRaw<{ waiting: number }[]>`
    SELECT count(*)::int AS waiting
      FROM pg_locks
     WHERE locktype = 'advisory'
       AND NOT granted
       AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
  return row?.waiting ?? 0;
}

beforeEach(async () => {
  world = await resetMemberWorld();
  await signInTo(world.admin, "admin", world.orgC);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "users.remove: the member events of the removed account",
  () => {
    it.each(["admin", "superadmin"] as const)(
      "%s working in C removes U: A and B each get their own membership, C gets nothing",
      async (role) => {
        const actor = world[role];
        await signInTo(actor, role, world.orgC);

        const result = await removeUserCommand(
          { userId: world.u.id },
          { serviceModeConfirmed: true, organizationId: world.orgC.id },
        );

        expect(result).toEqual({
          success: true,
          data: { userId: world.u.id },
        });
        expect(queuedProbe.delivered).toHaveLength(2);
        expect(queuedProbe.delivered).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: EMITTED_EVENT_ID,
              occurredAt: EMITTED_OCCURRED_AT,
              name: "organizations.member-removed",
              scope: "organization",
              organizationId: world.orgA.id,
              actorUserId: actor.id,
              impersonatedBy: null,
              payload: {
                memberId: world.memberInA,
                userId: world.u.id,
                role: "member",
              },
            }),
            expect.objectContaining({
              id: EMITTED_EVENT_ID,
              occurredAt: EMITTED_OCCURRED_AT,
              name: "organizations.member-removed",
              scope: "organization",
              organizationId: world.orgB.id,
              actorUserId: actor.id,
              impersonatedBy: null,
              payload: {
                memberId: world.memberInB,
                userId: world.u.id,
                role: "admin",
              },
            }),
          ]),
        );
        expect(memberProbe.removedUsers).toEqual([
          expect.objectContaining({
            name: "users.removed",
            organizationId: null,
            actorUserId: actor.id,
            payload: { userId: world.u.id },
          }),
        ]);
      },
    );

    it("commits one outbox row for each organization, both in one transaction", async () => {
      await removeUserCommand({ userId: world.u.id });

      const rows = await outboxRows();
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(
        expect.arrayContaining([
          {
            organizationId: world.orgA.id,
            payload: { subject: world.memberInA },
            transaction: rows[0]?.transaction,
          },
          {
            organizationId: world.orgB.id,
            payload: { subject: world.memberInB },
            transaction: rows[0]?.transaction,
          },
        ]),
      );
    });

    it("enqueues while the memberships are still committed and delivers in process once they are gone", async () => {
      await removeUserCommand({ userId: world.u.id });

      expect(memberProbe.whileEnqueued).toHaveLength(2);
      expect(memberProbe.whileEnqueued).toEqual(
        expect.arrayContaining([
          { organizationId: world.orgA.id, role: "member" },
          { organizationId: world.orgB.id, role: "admin" },
        ]),
      );
      expect(memberProbe.whileDelivered).toHaveLength(2);
      expect(memberProbe.whileDelivered).toEqual(
        expect.arrayContaining([
          { organizationId: world.orgA.id, role: null },
          { organizationId: world.orgB.id, role: null },
        ]),
      );
    });

    it.each([1, 2])(
      "a failure of enqueue number %i fails the removal and keeps the account, with no event left",
      async (insert) => {
        memberProbe.failAtInsert = insert;

        const result = await removeUserCommand({ userId: world.u.id });

        expect(result).toMatchObject({
          success: false,
          code: "users.remove-failed",
        });
        expect(queuedProbe.inserted).toBe(insert);
        expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
        expect(await outboxRows()).toEqual([]);
        expect(queuedProbe.delivered).toEqual([]);
        expect(memberProbe.removedUsers).toEqual([]);
      },
    );

    it("a user without memberships gets only users.removed", async () => {
      const loner = await createUser({ email: "loner@x.example" });

      const result = await removeUserCommand({ userId: loner.id });

      expect(result.success).toBe(true);
      expect(memberProbe.removedUsers).toEqual([
        expect.objectContaining({
          name: "users.removed",
          payload: { userId: loner.id },
        }),
      ]);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
    });
  },
);

describe.skipIf(!jobsInstalled)(
  "users.remove: a refused removal of a member of A and B",
  () => {
    it("last-admin leaves no event", async () => {
      await prisma.user.update({
        where: { id: world.u.id },
        data: { role: "admin" },
      });
      await prisma.user.updateMany({
        where: { id: { in: [world.admin.id, world.superadmin.id] } },
        data: { banned: true, banReason: "test", banExpires: null },
      });

      const result = await removeUserCommand({ userId: world.u.id });

      expect(result).toMatchObject({
        success: false,
        code: "users.last-admin",
      });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
      await expectNoEventLeft();
    });

    it("last-owner leaves no event", async () => {
      await prisma.member.deleteMany({
        where: { organizationId: world.orgB.id, userId: { not: world.u.id } },
      });
      await prisma.member.update({
        where: { id: world.memberInB },
        data: { role: "owner" },
      });

      const result = await removeUserCommand({ userId: world.u.id });

      expect(result).toMatchObject({
        success: false,
        code: "users.last-owner",
      });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
      await expectNoEventLeft();
    });

    it("a write lost to a concurrent role change leaves no committed or delivered event", async () => {
      let removal: ReturnType<typeof removeUserCommand> | undefined;
      await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_SET_LOCK_KEY})`;
          removal = removeUserCommand({ userId: world.u.id });
          await vi.waitFor(
            async () => expect(await blockedAdvisoryLocks()).toBe(1),
            { timeout: 10_000, interval: 20 },
          );
          await tx.user.update({
            where: { id: world.u.id },
            data: { role: "admin" },
          });
        },
        { timeout: 30_000, maxWait: 30_000 },
      );

      expect(await removal).toMatchObject({
        success: false,
        code: "users.remove-failed",
      });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
      expect(memberProbe.removedUsers).toEqual([]);
    });
  },
);

describe.skipIf(!jobsInstalled)(
  "users.remove: the length of the stored role",
  () => {
    it("a role of 65 characters skips the event of that membership only and logs one error without the role", async () => {
      await prisma.member.update({
        where: { id: world.memberInA },
        data: { role: "r".repeat(65) },
      });

      const result = await removeUserCommand({ userId: world.u.id });

      expect(result).toEqual({ success: true, data: { userId: world.u.id } });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(queuedProbe.delivered).toEqual([
        expect.objectContaining({
          name: "organizations.member-removed",
          organizationId: world.orgB.id,
          payload: {
            memberId: world.memberInB,
            userId: world.u.id,
            role: "admin",
          },
        }),
      ]);
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgB.id,
          payload: { subject: world.memberInB },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(memberProbe.removedUsers).toHaveLength(1);
      expect(
        logs.records.filter(({ level }) => level === "error"),
      ).toHaveLength(1);
      expect(inspect(logs.records, { depth: Infinity })).not.toContain(
        "rrrrrrrrrr",
      );
    });

    it("a role of exactly 64 characters is still announced", async () => {
      const stored = "r".repeat(64);
      await prisma.member.update({
        where: { id: world.memberInA },
        data: { role: stored },
      });

      await removeUserCommand({ userId: world.u.id });

      expect(queuedProbe.delivered).toHaveLength(2);
      expect(queuedProbe.delivered).toContainEqual(
        expect.objectContaining({
          organizationId: world.orgA.id,
          payload: {
            memberId: world.memberInA,
            userId: world.u.id,
            role: stored,
          },
        }),
      );
      expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    });
  },
);

describe.skipIf(!jobsInstalled)("users.remove: the other members", () => {
  it("a bystander of A keeps the membership and gets no event", async () => {
    const bystander = await createUser({ email: "bystander@a.example" });
    const membership = await addMember(world.orgA.id, bystander.id, "member");
    await createSession({
      userId: bystander.id,
      activeOrganizationId: world.orgA.id,
    });

    await removeUserCommand({ userId: world.u.id });

    expect(await accountOf(bystander.id)).toEqual({
      users: 1,
      memberships: 1,
      sessions: 1,
    });
    expect(queuedProbe.delivered).toHaveLength(2);
    expect(JSON.stringify(queuedProbe.delivered)).not.toContain(membership);
  });
});
