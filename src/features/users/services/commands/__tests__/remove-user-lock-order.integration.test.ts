import { serializeSignedCookie } from "better-call";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { commandHeaders } = vi.hoisted(() => ({
  commandHeaders: { value: new Headers() },
}));

vi.mock("@/server-registry.generated", async () =>
  (
    await import("@/features/users/__tests__/member-events-fixture")
  ).memberEventsRegistry(),
);
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => commandHeaders.value),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/english-translations"))
      .englishIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

import { auth } from "@/shared/lib/auth";
import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import { createSession } from "@/test/integration/database";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  backendPid,
  firstPidBlockedBy,
  interleave,
  untilWaitingOrSettled,
} from "../../../__tests__/lock-interleave-fixture";
import {
  accountOf,
  addMember,
  memberProbe,
  resetMemberWorld,
  type MemberWorld,
} from "../../../__tests__/member-events-fixture";
import { removeUserCommand } from "../remove-user-command";
import { setOrganizationRoleCommand } from "../set-organization-role-command";

const ACCOUNT_GONE = { users: 0, memberships: 0, sessions: 0 };

interface Delivered {
  name: string;
  organizationId: string;
  payload: { role: string };
}

let world: MemberWorld;
let logs: LogCapture;

async function headersOf(
  userId: string,
  organizationId: string,
): Promise<Headers> {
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
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

function removeU() {
  return removeUserCommand({ userId: world.u.id });
}

// WHY: a Prisma call starts only when it is awaited, and the race needs it started at once.
async function deleteOrganization(id: string): Promise<{ id: string }> {
  return await prisma.organization.delete({
    where: { id },
    select: { id: true },
  });
}

function removedMemberships(): Record<string, string>[] {
  return (queuedProbe.delivered as Delivered[])
    .filter(({ name }) => name === "organizations.member-removed")
    .map(({ organizationId, payload }) => ({
      organizationId,
      role: payload.role,
    }));
}

async function organizationExists(id: string): Promise<boolean> {
  return (await prisma.organization.count({ where: { id } })) === 1;
}

function expectNoErrorLogged(): void {
  expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
}

async function runWithDeleteBeforeFirstInsert<T>(
  run: () => Promise<T>,
  organizationId: string,
) {
  let deletion: Promise<string> | undefined;
  let seen = "never started";
  memberProbe.beforeFirstInsert = async () => {
    deletion = deleteOrganization(organizationId).then(
      () => "deleted",
      (error: { code: string }) => error.code,
    );
    seen = await untilWaitingOrSettled(deletion);
  };
  const result = await run();
  return { result, seen, deletion: await deletion };
}

beforeEach(async () => {
  world = await resetMemberWorld();
  commandHeaders.value = await headersOf(world.admin.id, world.orgC.id);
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

describe.skipIf(!jobsInstalled)("users.remove: a long transaction", () => {
  // WHY: Prisma ends a transaction after 5 seconds unless it is told otherwise, and 2500
  // memberships take longer; the held session row makes a small removal as long.
  it("a removal whose transaction is older than 5.5 seconds still succeeds with its events", async () => {
    let removal: ReturnType<typeof removeU> | undefined;
    await prisma.$transaction(
      async (tx) => {
        const pid = await backendPid(tx);
        await tx.$queryRaw`SELECT id FROM sessions WHERE user_id = ${world.u.id}::uuid FOR UPDATE`;
        removal = removeU();
        const removalPid = await firstPidBlockedBy(pid);
        await vi.waitFor(
          async () => {
            const [row] = await prisma.$queryRaw<{ old: boolean }[]>`
              SELECT clock_timestamp() - xact_start > interval '5.5 seconds' AS old
                FROM pg_stat_activity
               WHERE pid = ${removalPid}::int`;
            expect(row).toEqual({ old: true });
          },
          { timeout: 15_000, interval: 100 },
        );
      },
      { timeout: 30_000, maxWait: 30_000 },
    );

    expect(await removal).toEqual({
      success: true,
      data: { userId: world.u.id },
    });
    expectNoErrorLogged();
    expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
    expect(await outboxRows()).toHaveLength(2);
    expect(removedMemberships()).toHaveLength(2);
  });
});

describe.skipIf(!jobsInstalled).each(["admin", "owner"])(
  "users.remove of an %s of B while B is deleted",
  (role) => {
    beforeEach(async () => {
      await prisma.member.update({
        where: { id: world.memberInB },
        data: { role },
      });
    });

    it("the delete of B commits first: the removal succeeds with the event of A only", async () => {
      const [deletion, removal] = await interleave(
        { userId: world.u.id, organizationId: world.orgB.id },
        () => deleteOrganization(world.orgB.id),
        removeU,
      );

      expectNoErrorLogged();
      expect(removal).toEqual({ success: true, data: { userId: world.u.id } });
      expect(deletion).toEqual({ id: world.orgB.id });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(await organizationExists(world.orgB.id)).toBe(false);
      expect(removedMemberships()).toEqual([
        { organizationId: world.orgA.id, role: "member" },
      ]);
    });

    it("the removal holds B first: the delete waits, then both succeed with the events of A and B", async () => {
      const { result, seen, deletion } = await runWithDeleteBeforeFirstInsert(
        removeU,
        world.orgB.id,
      );

      expectNoErrorLogged();
      expect(seen).toBe("waiting");
      expect(result).toEqual({ success: true, data: { userId: world.u.id } });
      expect(deletion).toBe("deleted");
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(await organizationExists(world.orgB.id)).toBe(false);
      expect(removedMemberships()).toHaveLength(2);
      expect(removedMemberships()).toEqual(
        expect.arrayContaining([
          { organizationId: world.orgA.id, role: "member" },
          { organizationId: world.orgB.id, role },
        ]),
      );
    });
  },
);

describe.skipIf(!jobsInstalled)("users.remove: the lock order", () => {
  it("a removal that waits for a member row of A already holds B: the delete of B waits without a deadlock", async () => {
    await prisma.member.deleteMany({ where: { userId: world.u.id } });
    const userId = world.u.id;
    await prisma.member.create({
      data: {
        id: "00000000-0000-4000-8000-00000000000b",
        organizationId: world.orgB.id,
        userId,
        role: "admin",
      },
    });
    await prisma.member.create({
      data: {
        id: "ffffffff-ffff-4fff-8fff-fffffffffffa",
        organizationId: world.orgA.id,
        userId,
        role: "member",
      },
    });

    const [removal, deletion] = await interleave(
      { userId, organizationId: world.orgA.id },
      removeU,
      () => deleteOrganization(world.orgB.id),
    );

    expectNoErrorLogged();
    expect(removal).toEqual({ success: true, data: { userId } });
    expect(deletion).toEqual({ id: world.orgB.id });
    expect(removedMemberships()).toHaveLength(2);
  });
});

describe.skipIf(!jobsInstalled)("users.remove of one of two owners", () => {
  it("announces the role owner and leaves the other owner in B", async () => {
    await prisma.member.update({
      where: { id: world.memberInB },
      data: { role: "owner" },
    });

    expect(await removeU()).toEqual({
      success: true,
      data: { userId: world.u.id },
    });

    expect(removedMemberships()).toContainEqual({
      organizationId: world.orgB.id,
      role: "owner",
    });
    expect(
      await prisma.member.findMany({
        where: { organizationId: world.orgB.id },
        select: { role: true, user: { select: { email: true } } },
      }),
    ).toEqual([{ role: "owner", user: { email: "owner@b.example" } }]);
  });
});

describe.skipIf(!jobsInstalled)(
  "users.set-organization-role while the organization is deleted",
  () => {
    function promoteU() {
      return setOrganizationRoleCommand({ userId: world.u.id, role: "admin" });
    }

    beforeEach(async () => {
      await addMember(world.orgA.id, world.admin.id, "owner");
      commandHeaders.value = await headersOf(world.admin.id, world.orgA.id);
    });

    it("the role change holds A first: the delete waits, then both succeed", async () => {
      const { result, seen, deletion } = await runWithDeleteBeforeFirstInsert(
        promoteU,
        world.orgA.id,
      );

      expectNoErrorLogged();
      expect(seen).toBe("waiting");
      expect(result).toEqual({
        success: true,
        data: { userId: world.u.id, role: "admin" },
      });
      expect(deletion).toBe("deleted");
      expect(await organizationExists(world.orgA.id)).toBe(false);
    });

    it("the delete of A commits first: the role change is refused without an event", async () => {
      const [deletion, change] = await interleave(
        { userId: world.u.id, organizationId: world.orgA.id },
        () => deleteOrganization(world.orgA.id),
        promoteU,
      );

      expectNoErrorLogged();
      expect(deletion).toEqual({ id: world.orgA.id });
      expect(change).toMatchObject({ success: false });
      expect(await organizationExists(world.orgA.id)).toBe(false);
      expect(queuedProbe.delivered).toEqual([]);
    });
  },
);

describe.skipIf(!jobsInstalled)(
  "users.remove while better-auth writes the membership of B first",
  () => {
    let ownerHeaders: Headers;

    beforeEach(async () => {
      await addMember(world.orgB.id, world.admin.id, "owner");
      ownerHeaders = await headersOf(world.admin.id, world.orgB.id);
    });

    it("a changed role is the role of the event", async () => {
      const [, removal] = await interleave(
        { userId: world.u.id, organizationId: world.orgB.id },
        () =>
          auth.api.updateMemberRole({
            body: {
              memberId: world.memberInB,
              role: "member",
              organizationId: world.orgB.id,
            },
            headers: ownerHeaders,
          }),
        removeU,
      );

      expectNoErrorLogged();
      expect(removal).toEqual({ success: true, data: { userId: world.u.id } });
      expect(removedMemberships()).toHaveLength(2);
      expect(removedMemberships()).toEqual(
        expect.arrayContaining([
          { organizationId: world.orgA.id, role: "member" },
          { organizationId: world.orgB.id, role: "member" },
        ]),
      );
    });

    it("a removed member is announced once, by better-auth", async () => {
      const [, removal] = await interleave(
        { userId: world.u.id, organizationId: world.orgB.id },
        () =>
          auth.api.removeMember({
            body: {
              memberIdOrEmail: world.memberInB,
              organizationId: world.orgB.id,
            },
            headers: ownerHeaders,
          }),
        removeU,
      );

      expectNoErrorLogged();
      expect(removal).toEqual({ success: true, data: { userId: world.u.id } });
      expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
      expect(removedMemberships()).toHaveLength(2);
      expect(removedMemberships()).toEqual(
        expect.arrayContaining([
          { organizationId: world.orgA.id, role: "member" },
          { organizationId: world.orgB.id, role: "admin" },
        ]),
      );
    });
  },
);
