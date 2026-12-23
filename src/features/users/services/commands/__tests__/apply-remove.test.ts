import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockTx, soleOwnerOrganizationCount, timeline } = vi.hoisted(
  () => {
    const tx = {
      user: { deleteMany: vi.fn(), count: vi.fn() },
      member: { findMany: vi.fn() },
      session: { deleteMany: vi.fn() },
      $executeRaw: vi.fn(),
      $queryRaw: vi.fn(async () => [{ id: "locked-user" }]),
    };
    return {
      mockTx: tx,
      mockPrisma: {
        user: { deleteMany: vi.fn() },
        session: { deleteMany: vi.fn() },
        $transaction: vi.fn(),
      },
      soleOwnerOrganizationCount: vi.fn(),
      timeline: [] as string[],
    };
  },
);

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("../last-admin-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../last-admin-guard")>()),
  soleOwnerOrganizationCount,
}));

vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import { applyRemove } from "../account-write";

const NOW = new Date("2026-12-08T10:00:00.000Z");

const ADMIN_REMOVES_PLAIN_USER = {
  userId: "u1",
  readRole: "user",
  now: NOW,
  actorIsSuperadmin: false,
  targetIsGlobalAdmin: false,
  actorUserId: "s1",
} as const;

const ADMIN_REMOVES_ADMIN = {
  ...ADMIN_REMOVES_PLAIN_USER,
  userId: "a2",
  readRole: "admin",
  targetIsGlobalAdmin: true,
} as const;

function sessionDeleteNaming(userId: string) {
  return {
    where: expect.toSatisfy((where: unknown) =>
      JSON.stringify(where).includes(`"userId":"${userId}"`),
    ),
  };
}

beforeEach(() => {
  timeline.length = 0;
  vi.clearAllMocks();
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
  );
  mockTx.$executeRaw.mockImplementation(async () => {
    timeline.push("lock");
    return 0;
  });
  mockTx.user.count.mockImplementation(async () => {
    timeline.push("count");
    return 1;
  });
  soleOwnerOrganizationCount.mockImplementation(async () => {
    timeline.push("owners");
    return 0;
  });
  mockTx.member.findMany.mockResolvedValue([]);
  mockTx.session.deleteMany.mockImplementation(async () => {
    timeline.push("purge");
    return { count: 2 };
  });
  mockTx.user.deleteMany.mockImplementation(async () => {
    timeline.push("delete");
    return { count: 1 };
  });
});

describe("applyRemove: deleted memberships", () => {
  it("returns the organization ids of the memberships read inside the transaction when applied", async () => {
    mockTx.member.findMany.mockResolvedValue([
      { id: "m-a", organizationId: "org-a", userId: "u1", role: "member" },
      { id: "m-b", organizationId: "org-b", userId: "u1", role: "admin" },
    ]);

    expect(await applyRemove(ADMIN_REMOVES_PLAIN_USER)).toEqual({
      outcome: "applied",
      organizationIds: ["org-a", "org-b"],
    });
    expect(mockTx.member.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" } }),
    );
  });

  it("returns no organization ids when the removal is refused", async () => {
    mockTx.member.findMany.mockResolvedValue([
      { id: "m-a", organizationId: "org-a", userId: "u1", role: "member" },
    ]);
    soleOwnerOrganizationCount.mockResolvedValue(1);

    expect(await applyRemove(ADMIN_REMOVES_PLAIN_USER)).toEqual({
      outcome: "last-owner",
      organizationIds: [],
    });
  });
});

describe("applyRemove: success", () => {
  it("returns applied after one transaction that purges the sessions and then deletes the user row", async () => {
    const outcome = await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(outcome).toEqual({ outcome: "applied", organizationIds: [] });
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(timeline.filter((step) => step !== "lock")).toEqual([
      "owners",
      "purge",
      "delete",
    ]);
    expect(mockTx.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming("u1")],
    ]);
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.user.deleteMany).not.toHaveBeenCalled();
  });

  it("gives the transaction 60 seconds", async () => {
    await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ timeout: 60_000 }),
    );
  });

  it("deletes by id and the role that was read, and excludes superadmin rows for an admin actor", async () => {
    await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(mockTx.user.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "u1",
        role: "user",
        NOT: { role: { contains: "superadmin" } },
      },
    });
  });

  it("a superadmin actor's delete has no superadmin exclusion", async () => {
    await applyRemove({ ...ADMIN_REMOVES_PLAIN_USER, actorIsSuperadmin: true });

    expect(mockTx.user.deleteMany).toHaveBeenCalledWith({
      where: { id: "u1", role: "user" },
    });
  });

  it("asks for the sole owner organizations of the removed user inside the transaction", async () => {
    await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(soleOwnerOrganizationCount).toHaveBeenCalledWith(mockTx, "u1");
  });
});

describe("applyRemove: the last active admin", () => {
  it("a plain user target never consults the admin count even when it would be zero", async () => {
    mockTx.user.count.mockResolvedValue(0);

    const outcome = await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(outcome).toEqual({ outcome: "applied", organizationIds: [] });
    expect(mockTx.user.count).not.toHaveBeenCalled();
  });

  it("an admin target is refused when nobody else is an active admin: nothing purged, nothing deleted", async () => {
    mockTx.user.count.mockResolvedValue(0);

    const outcome = await applyRemove(ADMIN_REMOVES_ADMIN);

    expect(outcome).toEqual({ outcome: "last-admin", organizationIds: [] });
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });

  it("an admin target is removed when exactly one other active admin remains", async () => {
    mockTx.user.count.mockResolvedValue(1);

    expect(await applyRemove(ADMIN_REMOVES_ADMIN)).toEqual({
      outcome: "applied",
      organizationIds: [],
    });
    expect(mockTx.user.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("takes the lock before the count and the count before any write", async () => {
    await applyRemove(ADMIN_REMOVES_ADMIN);

    expect(timeline[0]).toBe("lock");
    expect(timeline.indexOf("count")).toBeGreaterThan(timeline.indexOf("lock"));
    expect(timeline.indexOf("count")).toBeLessThan(timeline.indexOf("purge"));
    expect(timeline.indexOf("count")).toBeLessThan(timeline.indexOf("delete"));
  });

  it("counts the admins other than the target", async () => {
    await applyRemove(ADMIN_REMOVES_ADMIN);

    expect(JSON.stringify(mockTx.user.count.mock.calls[0])).toContain("a2");
  });

  it("treats a stored role that is exactly superadmin as a global admin target when the flag says so", async () => {
    mockTx.user.count.mockResolvedValue(0);

    const outcome = await applyRemove({
      ...ADMIN_REMOVES_ADMIN,
      readRole: "superadmin",
      actorIsSuperadmin: true,
    });

    expect(outcome).toEqual({ outcome: "last-admin", organizationIds: [] });
  });
});

describe("applyRemove: the last owner", () => {
  it("is refused when the user is the only owner of an organization: nothing purged, nothing deleted", async () => {
    soleOwnerOrganizationCount.mockResolvedValue(1);

    const outcome = await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(outcome).toEqual({ outcome: "last-owner", organizationIds: [] });
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });

  it.each([1, 2, 5])(
    "is refused for %i sole owner organizations",
    async (count) => {
      soleOwnerOrganizationCount.mockResolvedValue(count);

      expect(await applyRemove(ADMIN_REMOVES_PLAIN_USER)).toEqual({
        outcome: "last-owner",
        organizationIds: [],
      });
    },
  );

  it("the last admin refusal wins over the last owner refusal", async () => {
    mockTx.user.count.mockResolvedValue(0);
    soleOwnerOrganizationCount.mockResolvedValue(1);

    expect(await applyRemove(ADMIN_REMOVES_ADMIN)).toEqual({
      outcome: "last-admin",
      organizationIds: [],
    });
  });

  it("an admin target with another admin left but the sole owner of an organization is refused as last owner", async () => {
    mockTx.user.count.mockResolvedValue(1);
    soleOwnerOrganizationCount.mockResolvedValue(1);

    expect(await applyRemove(ADMIN_REMOVES_ADMIN)).toEqual({
      outcome: "last-owner",
      organizationIds: [],
    });
  });

  it("a failing owner lookup rejects and deletes nothing", async () => {
    soleOwnerOrganizationCount.mockRejectedValue(new Error("lookup failed"));

    await expect(applyRemove(ADMIN_REMOVES_PLAIN_USER)).rejects.toThrow(
      "lookup failed",
    );
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });
});

describe("applyRemove: compare and set", () => {
  it("the lost write travels as an error named RemoveLostWrite out of the transaction and is answered as lost-write", async () => {
    const seen: unknown[] = [];
    mockPrisma.$transaction.mockImplementation(
      async (work: (tx: typeof mockTx) => Promise<unknown>) => {
        try {
          return await work(mockTx);
        } catch (error) {
          seen.push(error);
          throw error;
        }
      },
    );
    mockTx.user.deleteMany.mockResolvedValue({ count: 0 });

    const outcome = await applyRemove(ADMIN_REMOVES_PLAIN_USER);

    expect(outcome).toEqual({ outcome: "lost-write", organizationIds: [] });
    expect(seen).toHaveLength(1);
    expect((seen[0] as Error).name).toBe("RemoveLostWrite");
  });

  it("an unrelated error from the transaction is not turned into lost-write", async () => {
    mockTx.user.deleteMany.mockRejectedValue(new Error("db down"));

    await expect(applyRemove(ADMIN_REMOVES_PLAIN_USER)).rejects.toMatchObject({
      name: "Error",
      message: "db down",
    });
  });

  it("returns lost-write when the delete matched no row", async () => {
    mockTx.user.deleteMany.mockResolvedValue({ count: 0 });

    expect(await applyRemove(ADMIN_REMOVES_PLAIN_USER)).toEqual({
      outcome: "lost-write",
      organizationIds: [],
    });
  });

  it("a failing delete rejects", async () => {
    mockTx.user.deleteMany.mockRejectedValue(new Error("db down"));

    await expect(applyRemove(ADMIN_REMOVES_PLAIN_USER)).rejects.toThrow(
      "db down",
    );
  });

  it("a failing lock rejects before any read or write", async () => {
    mockTx.$executeRaw.mockRejectedValue(new Error("lock failed"));

    await expect(applyRemove(ADMIN_REMOVES_ADMIN)).rejects.toThrow(
      "lock failed",
    );
    expect(mockTx.user.count).not.toHaveBeenCalled();
    expect(mockTx.user.deleteMany).not.toHaveBeenCalled();
  });
});
