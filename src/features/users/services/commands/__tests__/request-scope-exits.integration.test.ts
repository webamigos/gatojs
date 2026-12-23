import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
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
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import {
  createInvitation,
  createOrganization,
  createUser,
} from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import type { Tx } from "../../../__tests__/lock-interleave-fixture";
import {
  accountOf,
  addMember,
  memberProbe,
  resetMemberWorld,
  signInTo,
  type MemberWorld,
} from "../../../__tests__/member-events-fixture";
import { applyRemove } from "../account-write";
import { lockAdminSet, soleOwnerOrganizationCount } from "../last-admin-guard";
import { removeUserCommand } from "../remove-user-command";
import {
  lockMembershipsOfUser,
  lockOrganizationAgainstDelete,
  lockOrganizationsOfUserAgainstDelete,
  lockUser,
} from "../row-locks";

const ACCOUNT_KEPT = { users: 1, memberships: 2, sessions: 1 };
const ACCOUNT_GONE = { users: 0, memberships: 0, sessions: 0 };
const LOCK_NOT_AVAILABLE = "55P03";

let world: MemberWorld;
let logs: LogCapture;
let outsider: Client;

function inC<T>(fn: () => Promise<T>): Promise<T> {
  return runInRequestOrganization({ organizationId: world.orgC.id }, fn);
}

function errorLines() {
  return logs.records.filter(({ level }) => level === "error");
}

async function lockFromOutside(table: string, id: string): Promise<string> {
  try {
    await outsider.query(
      `SELECT id FROM ${table} WHERE id = $1 FOR UPDATE NOWAIT`,
      [id],
    );
    return "free";
  } catch (error) {
    return (error as { code: string }).code;
  }
}

beforeEach(async () => {
  world = await resetMemberWorld();
  await signInTo(world.admin, "admin", world.orgC);
  outsider = new Client({ connectionString: process.env.DATABASE_URL });
  await outsider.connect();
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await outsider.end();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe("the locks of the users commands inside the request scope of C", () => {
  it("lockAdminSet takes its advisory lock", async () => {
    const held = await inC(() =>
      prisma.$transaction(async (tx) => {
        await lockAdminSet(tx);
        return withoutTenantScope(
          "test: advisory locks of this transaction",
          () => tx.$queryRaw`
            SELECT count(*)::int AS locks FROM pg_locks
            WHERE locktype = 'advisory' AND granted AND pid = pg_backend_pid()`,
        );
      }),
    );

    expect(held).toEqual([{ locks: 1 }]);
  });

  it.each([
    [
      "lockUser",
      (tx: Tx) => lockUser(tx, world.u.id),
      "users",
      () => world.u.id,
    ],
    [
      "lockOrganizationAgainstDelete",
      (tx: Tx) => lockOrganizationAgainstDelete(tx, world.orgA.id),
      "organizations",
      () => world.orgA.id,
    ],
    [
      "lockOrganizationsOfUserAgainstDelete",
      (tx: Tx) => lockOrganizationsOfUserAgainstDelete(tx, world.u.id),
      "organizations",
      () => world.orgB.id,
    ],
    [
      "lockMembershipsOfUser",
      (tx: Tx) => lockMembershipsOfUser(tx, world.u.id),
      "members",
      () => world.memberInB,
    ],
  ])(
    "%s holds the row until the transaction ends",
    async (_name, lock, table, id) => {
      expect(await lockFromOutside(table, id())).toBe("free");

      const during = await inC(() =>
        prisma.$transaction(async (tx) => {
          await lock(tx);
          return lockFromOutside(table, id());
        }),
      );

      expect(during).toBe(LOCK_NOT_AVAILABLE);
      expect(await lockFromOutside(table, id())).toBe("free");
    },
  );
});

describe("soleOwnerOrganizationCount inside the request scope of C", () => {
  it("counts the only owner of B and not one of two owners of A", async () => {
    const owner = await createUser({ email: "owner@many.example" });
    await addMember(world.orgA.id, owner.id, "owner");
    await prisma.member.deleteMany({
      where: { organizationId: world.orgB.id, role: "owner" },
    });
    await addMember(world.orgB.id, owner.id, "owner");

    const count = await inC(() =>
      prisma.$transaction((tx) => soleOwnerOrganizationCount(tx, owner.id)),
    );

    expect(count).toBe(1);
  });

  it("holds the membership of the other owner until the transaction ends", async () => {
    const other = await createUser({ email: "other@owner.example" });
    const otherOwnerInA = await addMember(world.orgA.id, other.id, "owner");
    const owner = await createUser({ email: "owner@many.example" });
    await addMember(world.orgA.id, owner.id, "owner");

    const during = await inC(() =>
      prisma.$transaction(async (tx) => {
        await soleOwnerOrganizationCount(tx, owner.id);
        return [
          await lockFromOutside("members", otherOwnerInA),
          await lockFromOutside("members", world.memberInA),
        ];
      }),
    );

    expect(during).toEqual([LOCK_NOT_AVAILABLE, "free"]);
    expect(await lockFromOutside("members", otherOwnerInA)).toBe("free");
  });
});

describe.skipIf(!jobsInstalled)(
  "the removal of a member of A and B inside the request scope of C",
  () => {
    function removeU() {
      return inC(() =>
        applyRemove({
          userId: world.u.id,
          actorUserId: world.admin.id,
          readRole: "user",
          now: new Date("2026-06-01T00:00:00.000Z"),
          actorIsSuperadmin: false,
          targetIsGlobalAdmin: false,
        }),
      );
    }

    it("applies and names both organizations", async () => {
      const result = await removeU();

      expect(result.outcome).toBe("applied");
      expect(result.organizationIds).toHaveLength(2);
      expect(result.organizationIds).toEqual(
        expect.arrayContaining([world.orgA.id, world.orgB.id]),
      );
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
    });

    it("queues one job for A and one for B, and none for C", async () => {
      await removeU();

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

    it("enqueues and delivers each event in the scope of its own organization", async () => {
      await removeU();

      expect(memberProbe.scopes).toHaveLength(4);
      expect(memberProbe.scopes).toEqual(
        expect.arrayContaining([
          { at: "enqueue", event: world.orgA.id, scope: world.orgA.id },
          { at: "enqueue", event: world.orgB.id, scope: world.orgB.id },
          { at: "delivery", event: world.orgA.id, scope: world.orgA.id },
          { at: "delivery", event: world.orgB.id, scope: world.orgB.id },
        ]),
      );
    });

    it("through the command succeeds without an error in the log", async () => {
      const result = await inC(() => removeUserCommand({ userId: world.u.id }));

      expect(result).toEqual({ success: true, data: { userId: world.u.id } });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(queuedProbe.delivered).toHaveLength(2);
      expect(errorLines()).toEqual([]);
    });

    it("of the only owner of B is refused and changes nothing", async () => {
      await prisma.member.deleteMany({
        where: { organizationId: world.orgB.id, role: "owner" },
      });
      await prisma.member.update({
        where: { id: world.memberInB },
        data: { role: "owner" },
      });

      expect(await removeU()).toEqual({
        outcome: "last-owner",
        organizationIds: [],
      });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
      expect(await outboxRows()).toEqual([]);
    });
  },
);

describe("undoSignup inside the request scope of the inviting organization", () => {
  it("removes the new user, sets the invitation back to pending and logs no error", async () => {
    const orgD = await createOrganization({
      name: "Org D",
      createdAt: new Date("2026-04-01T00:00:00.000Z"),
      members: [],
    });
    const invited = await createUser({ email: "invited@d.example" });
    await addMember(orgD.id, invited.id, "member");
    const invitation = await createInvitation({
      organizationId: orgD.id,
      inviterId: world.admin.id,
      email: "invited@d.example",
      status: "accepted",
      expiresAt: new Date("2999-01-01T00:00:00.000Z"),
    });

    await runInRequestOrganization({ organizationId: orgD.id }, () =>
      undoSignup({
        userId: invited.id,
        membership: {
          action: "join",
          organizationId: orgD.id,
          role: "member",
          invitationId: invitation.id,
        },
        applied: { organizationId: orgD.id, memberId: null },
      }),
    );

    expect(await accountOf(invited.id)).toEqual(ACCOUNT_GONE);
    await expect(
      prisma.invitation.findUniqueOrThrow({
        where: { id: invitation.id },
        select: { status: true },
      }),
    ).resolves.toEqual({ status: "pending" });
    expect(errorLines()).toEqual([]);
  });
});
