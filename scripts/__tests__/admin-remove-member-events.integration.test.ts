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

const { authOptions } = vi.hoisted(() => ({
  authOptions: { secondaryStorage: undefined as unknown },
}));

vi.mock("@/server-registry.generated", async () =>
  (
    await import("@/features/users/__tests__/member-events-fixture")
  ).memberEventsRegistry(),
);
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: {}, options: authOptions },
}));

import {
  accountOf,
  memberProbe,
  resetMemberWorld,
  type MemberWorld,
} from "@/features/users/__tests__/member-events-fixture";
import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { captureLogs, type LogCapture } from "@/test/logs";
import { adminRemove } from "../lib/admin-remove";

const ACCOUNT_KEPT = { users: 1, memberships: 2, sessions: 1 };
const ACCOUNT_GONE = { users: 0, memberships: 0, sessions: 0 };

let world: MemberWorld;
let logs: LogCapture;

function removeU(): Promise<void> {
  return adminRemove({
    email: "u@both.example",
    yes: true,
    confirm: async () => false,
  });
}

beforeEach(async () => {
  authOptions.secondaryStorage = undefined;
  world = await resetMemberWorld();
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

describe.skipIf(!jobsInstalled)("admin:remove member events", () => {
  it("announces the membership of A and of B without an actor, next to one users.removed", async () => {
    await removeU();

    expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
    expect(queuedProbe.delivered).toHaveLength(2);
    expect(queuedProbe.delivered).toEqual(
      expect.arrayContaining([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-removed",
          scope: "organization",
          organizationId: world.orgA.id,
          actorUserId: null,
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            memberId: world.memberInA,
            userId: world.u.id,
            role: "member",
          },
        },
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-removed",
          scope: "organization",
          organizationId: world.orgB.id,
          actorUserId: null,
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            memberId: world.memberInB,
            userId: world.u.id,
            role: "admin",
          },
        },
      ]),
    );
    expect(memberProbe.removedUsers).toEqual([
      expect.objectContaining({
        name: "users.removed",
        actorUserId: null,
        payload: { userId: world.u.id },
      }),
    ]);
  });

  it("commits one outbox row for each organization and delivers in process after the commit", async () => {
    await removeU();

    const rows = await outboxRows();
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          organizationId: world.orgA.id,
          payload: { subject: world.memberInA },
        }),
        expect.objectContaining({
          organizationId: world.orgB.id,
          payload: { subject: world.memberInB },
        }),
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

  it("a failing enqueue rejects the removal and keeps the account, with no event left", async () => {
    memberProbe.failAtInsert = 1;

    await expect(removeU()).rejects.toThrow("the enqueue failed");

    expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(memberProbe.removedUsers).toEqual([]);
  });

  it("a stored role of 65 characters does not stop the script and logs one error without the role", async () => {
    await prisma.member.update({
      where: { id: world.memberInA },
      data: { role: "r".repeat(65) },
    });

    await removeU();

    expect(await accountOf(world.u.id)).toEqual(ACCOUNT_GONE);
    expect(queuedProbe.delivered).toEqual([
      expect.objectContaining({
        organizationId: world.orgB.id,
        payload: {
          memberId: world.memberInB,
          userId: world.u.id,
          role: "admin",
        },
      }),
    ]);
    expect(logs.records.filter(({ level }) => level === "error")).toHaveLength(
      1,
    );
    expect(inspect(logs.records, { depth: Infinity })).not.toContain(
      "rrrrrrrrrr",
    );
  });

  it("still refuses a project with secondary storage, with the account kept and no event", async () => {
    authOptions.secondaryStorage = {};

    await expect(removeU()).rejects.toThrow(
      "Secondary storage keeps sessions that this script cannot end; removing a user is not supported with secondaryStorage",
    );

    expect(await accountOf(world.u.id)).toEqual(ACCOUNT_KEPT);
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
    expect(memberProbe.removedUsers).toEqual([]);
  });
});
