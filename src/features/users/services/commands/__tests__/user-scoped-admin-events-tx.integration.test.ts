import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { currentSession, audited } = vi.hoisted(() => ({
  audited: [] as unknown[],
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  return queuedProbeRegistry({
    module: "users",
    declared: {},
    subscribedTo: [
      "users.banned",
      "users.unbanned",
      "users.removed",
      "users.sessions-revoked",
      "users.role-changed",
    ],
    subjectField: "userId",
    jobScope: "system",
    auditSinks: [
      async (entry) => {
        audited.push(entry);
      },
    ],
  });
});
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
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: vi.fn(async () => currentSession.value) },
    options: { secondaryStorage: undefined },
  },
}));

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { banUserCommand } from "../ban-user-command";
import { removeUserCommand } from "../remove-user-command";
import { revokeUserSessionsCommand } from "../revoke-user-sessions-command";
import { setUserRoleCommand } from "../set-user-role-command";
import { unbanUserCommand } from "../unban-user-command";

let admin: { id: string };
let orgA: { id: string };
let target: { id: string };
let bystander: { id: string };

async function stateOf(id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { role: true, banned: true },
  });
  const sessions = await prisma.session.count({ where: { userId: id } });
  return { user, sessions };
}

async function suspend(id: string) {
  await prisma.user.update({
    where: { id },
    data: { banned: true, banReason: "earlier", banExpires: null },
  });
}

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  queuedProbe.reset();
  audited.length = 0;
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  target = await createUser({ email: "target@b.example" });
  bystander = await createUser({ email: "bystander@b.example" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [
      { userId: bystander.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  for (const user of [target, bystander]) {
    await createSession({ userId: user.id, activeOrganizationId: orgB.id });
  }
  const session = await createSession({
    userId: admin.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: admin.id, role: "admin" },
    session: { id: session.id, activeOrganizationId: orgA.id },
  };
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

interface TransactionCase {
  command: string;
  run: () => Promise<{ success: boolean }>;
  event: string;
  audits: number;
  failureCode: string;
  suspended: boolean;
  after: unknown;
}

const CASES: TransactionCase[] = [
  {
    command: "users.ban",
    run: () =>
      banUserCommand({
        userId: target.id,
        reason: "Spam",
        duration: "indefinite",
      }),
    event: "users.banned",
    audits: 1,
    failureCode: "users.ban-failed",
    suspended: false,
    after: { user: { role: "user", banned: true }, sessions: 0 },
  },
  {
    command: "users.unban",
    run: () => unbanUserCommand({ userId: target.id }),
    event: "users.unbanned",
    audits: 1,
    failureCode: "users.unban-failed",
    suspended: true,
    after: { user: { role: "user", banned: false }, sessions: 1 },
  },
  {
    command: "users.remove",
    run: () => removeUserCommand({ userId: target.id }),
    event: "users.removed",
    audits: 1,
    failureCode: "users.remove-failed",
    suspended: false,
    after: { user: null, sessions: 0 },
  },
  {
    command: "users.revoke-sessions",
    run: () => revokeUserSessionsCommand({ userId: target.id }),
    event: "users.sessions-revoked",
    audits: 1,
    failureCode: "users.revoke-failed",
    suspended: false,
    after: { user: { role: "user", banned: false }, sessions: 0 },
  },
  {
    command: "users.set-role",
    run: () => setUserRoleCommand({ userId: target.id, role: "admin" }),
    event: "users.role-changed",
    audits: 0,
    failureCode: "users.set-role-failed",
    suspended: false,
    after: { user: { role: "admin", banned: false }, sessions: 0 },
  },
];

describe.skipIf(!jobsInstalled).each(CASES)(
  "$command: the outbox row commits or rolls back with the write",
  (testCase) => {
    beforeEach(async () => {
      if (testCase.suspended) {
        await suspend(target.id);
      }
    });

    it("writes one outbox row without an organization, delivers the event once and leaves the bystander alone", async () => {
      const result = await testCase.run();

      expect(result.success).toBe(true);
      expect(await stateOf(target.id)).toEqual(testCase.after);
      expect(await stateOf(bystander.id)).toEqual({
        user: { role: "user", banned: false },
        sessions: 1,
      });
      expect(await outboxRows()).toEqual([
        {
          organizationId: null,
          payload: { subject: target.id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(queuedProbe.delivered).toEqual([
        expect.objectContaining({
          name: testCase.event,
          scope: "user",
          organizationId: null,
          actorUserId: admin.id,
        }),
      ]);
      expect(audited).toHaveLength(testCase.audits);
    });

    it("queues and delivers the event in the request scope of the admin's organization", async () => {
      const result = await testCase.run();

      expect(result.success).toBe(true);
      expect(queuedProbe.scopes).toEqual([
        { at: "enqueue", scope: orgA.id },
        { at: "delivery", scope: orgA.id },
      ]);
    });

    it("a failure after the outbox insert keeps the account and leaves no outbox row, event or audit entry", async () => {
      const before = {
        user: { role: "user", banned: testCase.suspended },
        sessions: 1,
      };
      queuedProbe.failAfterInsert = true;

      const result = await testCase.run();

      expect(result).toMatchObject({
        success: false,
        code: testCase.failureCode,
      });
      expect(queuedProbe.inserted).toBe(1);
      expect(await stateOf(target.id)).toEqual(before);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
      expect(audited).toEqual([]);
    });
  },
);

describe.skipIf(!jobsInstalled)("the transaction of the outbox row", () => {
  it.each([
    ["users.ban", () => banUserCommand({ userId: target.id, reason: "Spam" })],
    [
      "users.set-role",
      () => setUserRoleCommand({ userId: target.id, role: "admin" }),
    ],
  ])("%s writes the user row and the outbox row in one", async (_key, run) => {
    await run();

    const rows = await outboxRows();
    expect(rows).toHaveLength(1);
    expect(await writingTransaction("users", target.id)).toBe(
      rows[0]?.transaction,
    );
  });

  it("two identical suspensions of the same person each get their own outbox row", async () => {
    await banUserCommand({ userId: target.id, reason: "Spam" });
    await unbanUserCommand({ userId: target.id });
    await banUserCommand({ userId: target.id, reason: "Spam" });

    expect(await outboxRows()).toHaveLength(3);
    expect(
      queuedProbe.delivered.map((event) => (event as { name: string }).name),
    ).toEqual(["users.banned", "users.unbanned", "users.banned"]);
  });
});

describe.skipIf(!jobsInstalled)("refused changes", () => {
  it("demoting the last active admin leaves no outbox row and no event", async () => {
    await prisma.user.update({
      where: { id: target.id },
      data: { role: "admin" },
    });
    await suspend(admin.id);

    const result = await setUserRoleCommand({
      userId: target.id,
      role: "user",
    });

    expect(result).toMatchObject({ success: false, code: "users.last-admin" });
    expect(await stateOf(target.id)).toEqual({
      user: { role: "admin", banned: false },
      sessions: 1,
    });
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });

  it("setting the role the user already has leaves no outbox row and no event", async () => {
    const result = await setUserRoleCommand({
      userId: target.id,
      role: "user",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: target.id, role: "user" },
    });
    expect(await outboxRows()).toEqual([]);
    expect(queuedProbe.delivered).toEqual([]);
  });
});
