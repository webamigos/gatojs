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
import { undoSignup } from "@/shared/lib/auth/signup-undo";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  accountOf,
  addMember,
  memberProbe,
  resetMemberWorld,
  signInTo,
  type MemberWorld,
} from "../../../__tests__/member-events-fixture";
import {
  backendPid,
  firstPidBlockedBy,
  interleave,
  interleaveWhileHolding,
  pidsBlockedBy,
  type Tx,
} from "../../../__tests__/lock-interleave-fixture";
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

async function removeUWhileOpen(work: (tx: Tx) => Promise<void>) {
  let removal: ReturnType<typeof removeUserCommand> | undefined;
  await prisma.$transaction(
    async (tx) => {
      const pid = await backendPid(tx);
      await work(tx);
      removal = removeUserCommand({ userId: world.u.id });
      await firstPidBlockedBy(pid);
    },
    { timeout: 30_000, maxWait: 30_000 },
  );
  return removal;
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

async function removeUWhileItsRoleChanges() {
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
  return removal;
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
      "%s working in C removes U: A and B each get their own membership, C gets nothing, without service mode",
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
              serviceMode: false,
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
              serviceMode: false,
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
      const result = await removeUWhileItsRoleChanges();

      expect(result).toMatchObject({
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
      expect(logs.records.filter(({ level }) => level === "error")).toEqual([
        expect.objectContaining({
          message: "[USERS] Membership removed without an event: role too long",
          attributes: {
            memberId: world.memberInA,
            organizationId: world.orgA.id,
            userId: world.u.id,
          },
        }),
      ]);
      expect(inspect(logs.records, { depth: Infinity })).not.toContain(
        "rrrrrrrrrr",
      );
    });

    it("a removal that fails after the events were enqueued does not log the kept membership as removed", async () => {
      await prisma.member.update({
        where: { id: world.memberInA },
        data: { role: "r".repeat(65) },
      });

      const result = await removeUWhileItsRoleChanges();

      expect(result).toMatchObject({
        success: false,
        code: "users.remove-failed",
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
      expect(logs.records.map(({ message }) => message)).not.toContain(
        "[USERS] Membership removed without an event: role too long",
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

describe.skipIf(!jobsInstalled)(
  "users.remove: a membership added during the removal",
  () => {
    it("by a transaction that was open first and commits gets its own event", async () => {
      await prisma.member.delete({ where: { id: world.memberInB } });
      let joinedB = "";

      const result = await removeUWhileOpen(async (tx) => {
        const { id } = await tx.member.create({
          data: {
            organizationId: world.orgB.id,
            userId: world.u.id,
            role: "admin",
          },
          select: { id: true },
        });
        joinedB = id;
      });

      expect(result).toEqual({ success: true, data: { userId: world.u.id } });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(queuedProbe.delivered).toHaveLength(2);
      expect(queuedProbe.delivered).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            organizationId: world.orgA.id,
            payload: {
              memberId: world.memberInA,
              userId: world.u.id,
              role: "member",
            },
          }),
          expect.objectContaining({
            organizationId: world.orgB.id,
            payload: { memberId: joinedB, userId: world.u.id, role: "admin" },
          }),
        ]),
      );
    });

    it("that makes the user the only owner of an organization refuses the removal as last-owner", async () => {
      const orgD = await createOrganization({
        name: "Org D",
        createdAt: new Date("2026-04-01T00:00:00.000Z"),
        members: [],
      });

      const result = await removeUWhileOpen(async (tx) => {
        await tx.member.create({
          data: {
            organizationId: orgD.id,
            userId: world.u.id,
            role: "owner",
          },
        });
      });

      expect(result).toMatchObject({
        success: false,
        code: "users.last-owner",
      });
      expect(await accountOf(world.u.id)).toEqual({
        users: 1,
        memberships: 3,
        sessions: 1,
      });
      await expectNoEventLeft();
    });

    it("after the removal took the user waits, then fails, and leaves no member row and no event", async () => {
      let removal: ReturnType<typeof removeUserCommand> | undefined;
      let insertion: Promise<string> | undefined;
      let settled: string | undefined;
      let seenDuringRemoval = "";
      // WHY: the removal purges the sessions after it read the memberships, so a locked session
      // row stops it exactly between that read and the delete of the user.
      await prisma.$transaction(
        async (tx) => {
          const pid = await backendPid(tx);
          await tx.$queryRaw`SELECT id FROM sessions WHERE user_id = ${world.u.id}::uuid FOR UPDATE`;
          removal = removeUserCommand({ userId: world.u.id });
          const removalPid = await firstPidBlockedBy(pid);
          insertion = addMember(world.orgC.id, world.u.id, "member").then(
            () => (settled = "inserted"),
            (error: { code: string }) => (settled = error.code),
          );
          seenDuringRemoval = await vi.waitFor(
            async () => {
              const waiting = (await pidsBlockedBy(removalPid)).length === 1;
              if (settled === undefined && !waiting) {
                throw new Error("the insert has not reached the database");
              }
              return settled ?? "waiting";
            },
            { timeout: 10_000, interval: 20 },
          );
        },
        { timeout: 30_000, maxWait: 30_000 },
      );
      const result = await removal;

      expect(seenDuringRemoval).toBe("waiting");
      expect(await insertion).toBe("P2003");
      expect(result).toEqual({ success: true, data: { userId: world.u.id } });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(
        await prisma.member.count({ where: { organizationId: world.orgC.id } }),
      ).toBe(1);
      expect(queuedProbe.delivered).toHaveLength(2);
      expect(JSON.stringify(queuedProbe.delivered)).not.toContain(
        world.orgC.id,
      );
    });
  },
);

describe("users.remove and the undo of a failed sign-up of the same user", () => {
  let signedUp: { id: string };
  let orgD: { id: string };

  function undo(): Promise<void> {
    return undoSignup({
      userId: signedUp.id,
      membership: {
        action: "create",
        organizationName: "Org D",
        role: "owner",
      },
      applied: { organizationId: orgD.id, memberId: null },
    });
  }

  async function expectBothGoneWithoutAnError(): Promise<void> {
    expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    expect(await accountOf(signedUp.id)).toEqual(ACCOUNT_GONE);
    expect(await prisma.organization.count({ where: { id: orgD.id } })).toBe(0);
    expect(queuedProbe.delivered).toEqual([]);
    expect(memberProbe.removedUsers).toEqual([]);
  }

  beforeEach(async () => {
    signedUp = await createUser({ email: "new@d.example" });
    orgD = await createOrganization({
      name: "Org D",
      createdAt: new Date("2026-04-01T00:00:00.000Z"),
      members: [{ userId: signedUp.id, role: "owner" }],
    });
    await createSession({
      userId: signedUp.id,
      activeOrganizationId: orgD.id,
    });
  });

  it("the undo starts first: it removes both, and the removal finds no user to delete", async () => {
    const [, removal] = await interleave(
      { userId: signedUp.id, organizationId: orgD.id },
      undo,
      () => removeUserCommand({ userId: signedUp.id }),
    );

    await expectBothGoneWithoutAnError();
    expect(removal).toMatchObject({
      success: false,
      code: "users.remove-failed",
    });
  });

  it("the undo holds the user and waits for the organization: the removal waits for the undo without a deadlock", async () => {
    const [, removal] = await interleaveWhileHolding(
      (tx) =>
        tx.$queryRaw`SELECT id FROM organizations WHERE id = ${orgD.id}::uuid FOR KEY SHARE`,
      undo,
      () => removeUserCommand({ userId: signedUp.id }),
    );

    await expectBothGoneWithoutAnError();
    expect(removal).toMatchObject({
      success: false,
      code: "users.remove-failed",
    });
  });

  it("the removal starts first: it is refused for the only owner, and the undo then removes both", async () => {
    const [removal] = await interleave(
      { userId: signedUp.id, organizationId: orgD.id },
      () => removeUserCommand({ userId: signedUp.id }),
      undo,
    );

    await expectBothGoneWithoutAnError();
    expect(removal).toMatchObject({ success: false, code: "users.last-owner" });
  });
});

describe.skipIf(!jobsInstalled)(
  "users.remove and the undo of a failed sign-up by invitation",
  () => {
    let invited: { id: string };
    let invitation: { id: string };
    let otherInvitation: { id: string };

    function undo(): Promise<void> {
      return undoSignup({
        userId: invited.id,
        membership: {
          action: "join",
          organizationId: world.orgA.id,
          role: "member",
          invitationId: invitation.id,
        },
        applied: { organizationId: world.orgA.id, memberId: null },
      });
    }

    function remove() {
      return removeUserCommand({ userId: invited.id });
    }

    async function statusOf(id: string): Promise<string> {
      const { status } = await prisma.invitation.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      return status;
    }

    async function expectUndoneWithoutAnError(): Promise<void> {
      expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
      expect(await accountOf(invited.id)).toEqual(ACCOUNT_GONE);
      expect(await statusOf(invitation.id)).toBe("pending");
      expect(await statusOf(otherInvitation.id)).toBe("accepted");
      expect(
        await prisma.organization.count({ where: { id: world.orgA.id } }),
      ).toBe(1);
    }

    beforeEach(async () => {
      invited = await createUser({ email: "invited@a.example" });
      await addMember(world.orgA.id, invited.id, "member");
      const accepted = {
        organizationId: world.orgA.id,
        inviterId: world.admin.id,
        status: "accepted" as const,
        expiresAt: new Date("2999-01-01T00:00:00.000Z"),
      };
      invitation = await createInvitation({
        ...accepted,
        email: "invited@a.example",
      });
      otherInvitation = await createInvitation({
        ...accepted,
        email: "other@a.example",
      });
    });

    it("an account removed before the undo starts still gets its invitation back to pending", async () => {
      expect(await remove()).toEqual({
        success: true,
        data: { userId: invited.id },
      });

      await undo();

      await expectUndoneWithoutAnError();
    });

    it("an undo that waits for the running removal still sets the invitation back to pending", async () => {
      const [removal] = await interleave(
        { userId: invited.id, organizationId: world.orgA.id },
        remove,
        undo,
      );

      await expectUndoneWithoutAnError();
      expect(removal).toEqual({ success: true, data: { userId: invited.id } });
    });

    it("a removal that waits for the running undo finds no user to delete and emits nothing", async () => {
      const [, removal] = await interleave(
        { userId: invited.id, organizationId: world.orgA.id },
        undo,
        remove,
      );

      await expectUndoneWithoutAnError();
      expect(removal).toMatchObject({
        success: false,
        code: "users.remove-failed",
      });
      await expectNoEventLeft();
    });
  },
);
