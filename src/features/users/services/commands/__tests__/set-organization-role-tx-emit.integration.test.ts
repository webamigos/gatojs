import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import { createUser } from "@/test/integration/database";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  addMember,
  memberProbe,
  resetMemberWorld,
  signInTo,
  type MemberWorld,
} from "../../../__tests__/member-events-fixture";
import { setOrganizationRoleCommand } from "../set-organization-role-command";

let world: MemberWorld;

async function roleOfMember(id: string): Promise<string> {
  const { role } = await prisma.member.findUniqueOrThrow({
    where: { id },
    select: { role: true },
  });
  return role;
}

async function expectNoEvent(): Promise<void> {
  expect(await outboxRows()).toEqual([]);
  expect(queuedProbe.inserted).toBe(0);
  expect(queuedProbe.delivered).toEqual([]);
}

beforeEach(async () => {
  world = await resetMemberWorld();
  await addMember(world.orgA.id, world.admin.id, "owner");
  await signInTo(world.admin, "admin", world.orgA);
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "users.set-organization-role: the event joins the transaction of the change",
  () => {
    it("member to admin writes the member row and the outbox row in one transaction", async () => {
      const result = await setOrganizationRoleCommand({
        userId: world.u.id,
        role: "admin",
      });

      expect(result).toEqual({
        success: true,
        data: { userId: world.u.id, role: "admin" },
      });
      expect(await roleOfMember(world.memberInA)).toBe("admin");
      expect(await outboxRows()).toEqual([
        {
          organizationId: world.orgA.id,
          payload: { subject: world.memberInA },
          transaction: await writingTransaction("members", world.memberInA),
        },
      ]);
      expect(queuedProbe.delivered).toEqual([
        {
          id: EMITTED_EVENT_ID,
          occurredAt: EMITTED_OCCURRED_AT,
          name: "organizations.member-role-changed",
          scope: "organization",
          organizationId: world.orgA.id,
          actorUserId: world.admin.id,
          serviceMode: false,
          impersonatedBy: null,
          payload: {
            memberId: world.memberInA,
            userId: world.u.id,
            previousRole: "member",
            role: "admin",
          },
        },
      ]);
    });

    it("enqueues while the old role is still committed and delivers in process after the commit", async () => {
      await setOrganizationRoleCommand({ userId: world.u.id, role: "admin" });

      expect(memberProbe.whileEnqueued).toEqual([
        { organizationId: world.orgA.id, role: "member" },
      ]);
      expect(memberProbe.whileDelivered).toEqual([
        { organizationId: world.orgA.id, role: "admin" },
      ]);
    });

    it("a failing enqueue fails the command, keeps the role member and leaves no event", async () => {
      memberProbe.failAtInsert = 1;

      const result = await setOrganizationRoleCommand({
        userId: world.u.id,
        role: "admin",
      });

      expect(result).toMatchObject({
        success: false,
        code: "users.set-organization-role-failed",
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(await roleOfMember(world.memberInA)).toBe("member");
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
    });

    it("another member of A with the same old role stays a member", async () => {
      const other = await createUser({ email: "other@a.example" });
      const otherMemberInA = await addMember(world.orgA.id, other.id, "member");

      const result = await setOrganizationRoleCommand({
        userId: world.u.id,
        role: "admin",
      });

      expect(result).toEqual({
        success: true,
        data: { userId: world.u.id, role: "admin" },
      });
      expect(await roleOfMember(world.memberInA)).toBe("admin");
      expect(await roleOfMember(otherMemberInA)).toBe("member");
    });

    it("the unchanged role member succeeds without an event", async () => {
      const result = await setOrganizationRoleCommand({
        userId: world.u.id,
        role: "member",
      });

      expect(result).toEqual({
        success: true,
        data: { userId: world.u.id, role: "member" },
      });
      await expectNoEvent();
    });

    it("the refused role owner leaves the role member and no event", async () => {
      const result = await setOrganizationRoleCommand({
        userId: world.u.id,
        role: "owner",
      });

      expect(result).toMatchObject({
        success: false,
        code: "users.role-not-assignable",
      });
      expect(await roleOfMember(world.memberInA)).toBe("member");
      await expectNoEvent();
    });
  },
);
