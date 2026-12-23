// @vitest-environment node
import { inspect } from "node:util";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { testId } from "@/test/ids";

const { mockTx, mockPrisma, mockLogger, session, soleOwnerOrganizationCount } =
  vi.hoisted(() => ({
    mockTx: {
      user: { deleteMany: vi.fn(), count: vi.fn() },
      member: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
      session: { deleteMany: vi.fn() },
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(async () => [{ id: "locked-user" }]),
    },
    mockPrisma: { user: { findUnique: vi.fn() }, $transaction: vi.fn() },
    mockLogger: {
      warn: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    },
    session: { get: vi.fn(), context: vi.fn() },
    soleOwnerOrganizationCount: vi.fn(),
  }));

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: session.get },
    options: { secondaryStorage: undefined },
  },
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => session.context(),
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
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
vi.mock("../last-admin-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../last-admin-guard")>()),
  soleOwnerOrganizationCount,
}));
vi.mock("@/server-registry.generated", async () =>
  (await import("./member-events-unit-fixture")).memberTraceRegistry(),
);

import { removeUserCommand } from "../remove-user-command";
import { setOrganizationRoleCommand } from "../set-organization-role-command";
import { ADMIN_CONTEXT, SESSION_OF } from "./account-command-fixtures";
import { memberTrace } from "./member-events-unit-fixture";

const ADMIN = testId("a1");
const WORKING_ORG = testId("org-1");
const U = testId("u2");
const ORG_A = testId("org-a");
const ORG_B = testId("org-b");
const M_A = testId("m-a");
const M_B = testId("m-b");

const IN_A = { id: M_A, organizationId: ORG_A, userId: U, role: "member" };
const IN_B = { id: M_B, organizationId: ORG_B, userId: U, role: "admin" };

function step(name: string, count: number) {
  return async () => {
    memberTrace.timeline.push(name);
    return { count };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  memberTrace.reset();
  session.get.mockResolvedValue(SESSION_OF.admin);
  session.context.mockResolvedValue(ADMIN_CONTEXT);
  mockPrisma.user.findUnique.mockResolvedValue({
    id: U,
    email: "u2@example.com",
    role: "user",
    banned: false,
    banExpires: null,
  });
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => {
      const result = await work(mockTx);
      memberTrace.timeline.push("commit");
      return result;
    },
  );
  soleOwnerOrganizationCount.mockResolvedValue(0);
  mockTx.$executeRaw.mockResolvedValue(0);
  mockTx.user.count.mockResolvedValue(1);
  mockTx.session.deleteMany.mockResolvedValue({ count: 1 });
  mockTx.user.deleteMany.mockResolvedValue({ count: 1 });
  mockTx.member.findMany.mockResolvedValue([IN_A, IN_B]);
  mockTx.member.findFirst.mockResolvedValue({ id: M_A, role: "member" });
  mockTx.member.updateMany.mockImplementation(step("change role", 1));
});

describe("users.remove: member events around the commit", () => {
  it("announces each membership to its own organization with its own role and the acting admin", async () => {
    await removeUserCommand({ userId: U });

    expect(memberTrace.events).toHaveLength(2);
    expect(memberTrace.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "organizations.member-removed",
          organizationId: ORG_A,
          actorUserId: ADMIN,
          serviceMode: false,
          payload: { memberId: M_A, userId: U, role: "member" },
        }),
        expect.objectContaining({
          name: "organizations.member-removed",
          organizationId: ORG_B,
          actorUserId: ADMIN,
          serviceMode: false,
          payload: { memberId: M_B, userId: U, role: "admin" },
        }),
      ]),
    );
  });

  it("enqueues both through the removal transaction and runs the in-process subscribers after the commit", async () => {
    await removeUserCommand({ userId: U });

    expect(memberTrace.timeline).toEqual([
      "enqueue",
      "enqueue",
      "commit",
      "plain",
      "plain",
    ]);
    expect(memberTrace.enqueue.mock.calls[0]?.[1]?.tx).toBe(mockTx);
    expect(memberTrace.enqueue.mock.calls[1]?.[1]?.tx).toBe(mockTx);
  });

  it("a failing enqueue fails the removal before the commit", async () => {
    memberTrace.enqueue.mockRejectedValue(new Error("insert failed"));

    const result = await removeUserCommand({ userId: U });

    expect(result).toMatchObject({
      success: false,
      code: "users.remove-failed",
    });
    expect(memberTrace.timeline).toEqual([]);
    expect(memberTrace.events).toEqual([]);
  });

  it("a commit that fails after the enqueue delivers nothing in process", async () => {
    mockPrisma.$transaction.mockImplementation(
      async (work: (tx: typeof mockTx) => Promise<unknown>) => {
        await work(mockTx);
        throw new Error("commit failed");
      },
    );

    const result = await removeUserCommand({ userId: U });

    expect(result).toMatchObject({
      success: false,
      code: "users.remove-failed",
    });
    expect(memberTrace.timeline).toEqual(["enqueue", "enqueue"]);
    expect(memberTrace.events).toEqual([]);
  });

  it.each([
    [
      "last-owner",
      "users.last-owner",
      () => soleOwnerOrganizationCount.mockResolvedValue(1),
    ],
    [
      "a lost write",
      "users.remove-failed",
      () => mockTx.user.deleteMany.mockResolvedValue({ count: 0 }),
    ],
  ])("%s delivers nothing", async (_label, code, arrange) => {
    arrange();

    const result = await removeUserCommand({ userId: U });

    expect(result).toMatchObject({ success: false, code });
    expect(memberTrace.events).toEqual([]);
  });

  it("a stored role of 65 characters skips that event only and logs one error without the role", async () => {
    mockTx.member.findMany.mockResolvedValue([
      { ...IN_A, role: "r".repeat(65) },
      IN_B,
    ]);

    const result = await removeUserCommand({ userId: U });

    expect(result).toEqual({ success: true, data: { userId: U } });
    expect(memberTrace.events).toEqual([
      expect.objectContaining({
        organizationId: ORG_B,
        payload: { memberId: M_B, userId: U, role: "admin" },
      }),
    ]);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
    expect(
      inspect(mockLogger.error.mock.calls, { depth: Infinity }),
    ).not.toContain("rrrrrrrrrr");
  });
});

describe("users.set-organization-role: the event around the commit", () => {
  it("enqueues through the transaction after the change and runs the in-process subscriber after the commit", async () => {
    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "admin",
    });

    expect(result).toEqual({
      success: true,
      data: { userId: U, role: "admin" },
    });
    expect(memberTrace.timeline).toEqual([
      "change role",
      "enqueue",
      "commit",
      "plain",
    ]);
    expect(memberTrace.enqueue.mock.calls[0]?.[1]?.tx).toBe(mockTx);
    expect(memberTrace.events).toEqual([
      expect.objectContaining({
        name: "organizations.member-role-changed",
        organizationId: WORKING_ORG,
        actorUserId: ADMIN,
        payload: {
          memberId: M_A,
          userId: U,
          previousRole: "member",
          role: "admin",
        },
      }),
    ]);
  });

  it("a failing enqueue fails the command before the commit and delivers nothing", async () => {
    memberTrace.enqueue.mockRejectedValue(new Error("insert failed"));

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "admin",
    });

    expect(result).toMatchObject({
      success: false,
      code: "users.set-organization-role-failed",
    });
    expect(memberTrace.timeline).toEqual(["change role"]);
    expect(memberTrace.events).toEqual([]);
  });

  it("a write lost to a concurrent change delivers nothing", async () => {
    mockTx.member.updateMany.mockResolvedValue({ count: 0 });

    const result = await setOrganizationRoleCommand({
      userId: U,
      role: "admin",
    });

    expect(result).toMatchObject({
      success: false,
      code: "users.set-organization-role-failed",
    });
    expect(memberTrace.timeline).toEqual(["commit"]);
    expect(memberTrace.events).toEqual([]);
  });
});
