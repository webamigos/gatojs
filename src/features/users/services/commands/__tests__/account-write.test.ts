import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockTx } = vi.hoisted(() => {
  const tx = {
    user: { updateMany: vi.fn(), count: vi.fn() },
    session: { deleteMany: vi.fn() },
    $executeRaw: vi.fn(),
  };
  return {
    mockTx: tx,
    mockPrisma: {
      user: { updateMany: vi.fn(), update: vi.fn() },
      session: { deleteMany: vi.fn() },
      $transaction: vi.fn(),
    },
  };
});

vi.mock("@/shared/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));

import {
  applyBan,
  applyRole,
  applyUnban,
  purgeSessions,
} from "../account-write";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const EXPIRES = new Date("2026-12-11T10:00:00.000Z");

const SUPERADMIN_BAN = {
  userId: "u1",
  reason: "chargeback abuse",
  banExpires: EXPIRES,
  now: NOW,
  actorIsSuperadmin: true,
  targetIsGlobalAdmin: false,
};

const ADMIN_BAN = { ...SUPERADMIN_BAN, actorIsSuperadmin: false };

const timeline: string[] = [];

function updateCalls() {
  return [
    ...mockTx.user.updateMany.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
  ];
}

function sessionDeleteNaming(userId: string) {
  return {
    where: expect.toSatisfy((where: unknown) =>
      JSON.stringify(where).includes(`"userId":"${userId}"`),
    ),
  };
}

beforeEach(() => {
  timeline.length = 0;
  mockTx.$executeRaw.mockReset();
  mockTx.user.count.mockReset();
  mockTx.$executeRaw.mockImplementation(async () => {
    timeline.push("lock");
    return 0;
  });
  mockTx.user.count.mockImplementation(async () => {
    timeline.push("count");
    return 1;
  });
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockTx) => Promise<unknown>) => work(mockTx),
  );
  mockTx.user.updateMany.mockImplementation(async () => {
    timeline.push("update");
    return { count: 1 };
  });
  mockPrisma.user.updateMany.mockImplementation(async () => {
    timeline.push("update");
    return { count: 1 };
  });
  mockTx.session.deleteMany.mockImplementation(async () => {
    timeline.push("purge");
    return { count: 3 };
  });
  mockPrisma.session.deleteMany.mockResolvedValue({ count: 3 });
});

describe("applyBan", () => {
  it("returns applied and purges the sessions when it updated exactly one row", async () => {
    const applied = await applyBan(SUPERADMIN_BAN);

    expect(applied).toBe("applied");
    expect(mockTx.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.session.deleteMany.mock.calls).toEqual([
      [sessionDeleteNaming("u1")],
    ]);
  });

  it("runs the lock, the update and the purge inside one transaction, in that order", async () => {
    await applyBan(SUPERADMIN_BAN);

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(timeline).toEqual(["lock", "update", "purge"]);
    expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("writes the reason, the flag and the expiry with the compare and set on the not-suspended states", async () => {
    await applyBan(SUPERADMIN_BAN);

    expect(mockTx.user.updateMany).toHaveBeenCalledTimes(1);
    expect(mockTx.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: "u1",
        OR: [
          { banned: false },
          { banned: null },
          { banExpires: { lt: new Date("2026-12-04T10:00:00.000Z") } },
        ],
      },
      data: {
        banned: true,
        banReason: "chargeback abuse",
        banExpires: new Date("2026-12-11T10:00:00.000Z"),
      },
    });
  });

  it("writes a null expiry for an indefinite ban", async () => {
    await applyBan({ ...SUPERADMIN_BAN, banExpires: null });

    expect(mockTx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { banned: true, banReason: "chargeback abuse", banExpires: null },
      }),
    );
  });

  it("returns false and purges nothing when the compare and set matched no row", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });

    const applied = await applyBan(SUPERADMIN_BAN);

    expect(applied).toBe("lost-write");
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("does not mention the superadmin role in the filter for a superadmin actor", async () => {
    await applyBan(SUPERADMIN_BAN);

    const [{ where }] = mockTx.user.updateMany.mock.calls[0] as [
      { where: unknown },
    ];
    expect(JSON.stringify(where)).not.toContain("superadmin");
  });

  it("excludes superadmin accounts in the filter for a non-superadmin actor, keeping the id and the state predicate", async () => {
    await applyBan(ADMIN_BAN);

    const [{ where }] = mockTx.user.updateMany.mock.calls[0] as [
      { where: { id: string; OR: unknown } },
    ];
    expect(JSON.stringify(where)).toContain("superadmin");
    expect(where.id).toBe("u1");
    expect(where.OR).toEqual([
      { banned: false },
      { banned: null },
      { banExpires: { lt: new Date("2026-12-04T10:00:00.000Z") } },
    ]);
  });

  it("propagates a failing update and never purges", async () => {
    mockTx.user.updateMany.mockRejectedValue(new Error("db down"));

    await expect(applyBan(SUPERADMIN_BAN)).rejects.toThrow("db down");
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
  });

  it("propagates a failing purge so the transaction rolls back", async () => {
    mockTx.session.deleteMany.mockRejectedValue(new Error("purge failed"));

    await expect(applyBan(SUPERADMIN_BAN)).rejects.toThrow("purge failed");
  });
});

describe("applyBan: last active admin guard", () => {
  const ADMIN_TARGET = { ...ADMIN_BAN, targetIsGlobalAdmin: true };

  it("takes an advisory transaction lock exactly once, before anything else", async () => {
    await applyBan(ADMIN_TARGET);

    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings] = mockTx.$executeRaw.mock.calls[0] as [string[]];
    expect(strings.join("")).toContain("pg_advisory_xact_lock");
    expect(timeline[0]).toBe("lock");
  });

  it("takes the lock for a target that is not a global admin too, and does not count", async () => {
    await applyBan(ADMIN_BAN);

    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mockTx.user.count).not.toHaveBeenCalled();
    expect(timeline).toEqual(["lock", "update", "purge"]);
  });

  it("counts the other active admins after the lock and before the write when the target is a global admin", async () => {
    await applyBan(ADMIN_TARGET);

    expect(mockTx.user.count).toHaveBeenCalledTimes(1);
    expect(timeline).toEqual(["lock", "count", "update", "purge"]);
  });

  it("excludes the target from the count and evaluates activity at the given time", async () => {
    await applyBan(ADMIN_TARGET);

    const serialized = JSON.stringify(mockTx.user.count.mock.calls[0]);
    expect(serialized).toContain("u1");
    expect(serialized).toContain("2026-12-04T10:00:00.000Z");
  });

  it("returns last-admin and writes nothing when no other active admin remains", async () => {
    mockTx.user.count.mockResolvedValue(0);

    const result = await applyBan(ADMIN_TARGET);

    expect(result).toBe("last-admin");
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
  });

  it("returns applied when exactly one other active admin remains", async () => {
    mockTx.user.count.mockResolvedValue(1);

    expect(await applyBan(ADMIN_TARGET)).toBe("applied");
  });

  it("returns applied when several other active admins remain", async () => {
    mockTx.user.count.mockResolvedValue(5);

    expect(await applyBan(ADMIN_TARGET)).toBe("applied");
  });

  it("ignores a zero count when the target is not a global admin", async () => {
    mockTx.user.count.mockResolvedValue(0);

    expect(await applyBan(ADMIN_BAN)).toBe("applied");
  });

  it("returns lost-write, not last-admin, when the guard passes and the compare and set matches nothing", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });

    expect(await applyBan(ADMIN_TARGET)).toBe("lost-write");
  });

  it("propagates a failing lock and writes nothing", async () => {
    mockTx.$executeRaw.mockRejectedValue(new Error("lock failed"));

    await expect(applyBan(ADMIN_TARGET)).rejects.toThrow("lock failed");
    expect(mockTx.user.count).not.toHaveBeenCalled();
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
  });

  it("propagates a failing count and writes nothing", async () => {
    mockTx.user.count.mockRejectedValue(new Error("count failed"));

    await expect(applyBan(ADMIN_TARGET)).rejects.toThrow("count failed");
    expect(mockTx.user.updateMany).not.toHaveBeenCalled();
  });
});

describe("applyUnban", () => {
  it("returns true when it updated exactly one row", async () => {
    expect(await applyUnban({ userId: "u1", now: NOW })).toBe(true);
  });

  it("compares and sets on a suspended row whose expiry is null or not before now, clearing all three fields", async () => {
    await applyUnban({ userId: "u1", now: NOW });

    expect(updateCalls()).toEqual([
      [
        {
          where: {
            id: "u1",
            banned: true,
            OR: [
              { banExpires: null },
              { banExpires: { gte: new Date("2026-12-04T10:00:00.000Z") } },
            ],
          },
          data: { banned: false, banReason: null, banExpires: null },
        },
      ],
    ]);
  });

  it("returns false when no row matched", async () => {
    mockTx.user.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.user.updateMany.mockResolvedValue({ count: 0 });

    expect(await applyUnban({ userId: "u1", now: NOW })).toBe(false);
  });

  it("leaves the sessions alone", async () => {
    await applyUnban({ userId: "u1", now: NOW });

    expect(mockTx.session.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.session.deleteMany).not.toHaveBeenCalled();
  });

  it("propagates a failing update", async () => {
    mockTx.user.updateMany.mockRejectedValue(new Error("db down"));
    mockPrisma.user.updateMany.mockRejectedValue(new Error("db down"));

    await expect(applyUnban({ userId: "u1", now: NOW })).rejects.toThrow(
      "db down",
    );
  });
});

describe("applyRole", () => {
  it("returns applied without an onApplied callback when it updated exactly one row", async () => {
    const applied = await applyRole({
      userId: "u1",
      role: "admin",
      readRole: "user",
      now: NOW,
      actorIsSuperadmin: true,
      losesAnAdmin: false,
    });

    expect(applied).toBe("applied");
  });
});

describe("purgeSessions", () => {
  it("deletes every session of the user", async () => {
    await expect(purgeSessions("u1")).resolves.toBeUndefined();

    expect([
      ...mockTx.session.deleteMany.mock.calls,
      ...mockPrisma.session.deleteMany.mock.calls,
    ]).toEqual([[sessionDeleteNaming("u1")]]);
  });

  it("propagates a failing delete", async () => {
    mockTx.session.deleteMany.mockRejectedValue(new Error("db down"));
    mockPrisma.session.deleteMany.mockRejectedValue(new Error("db down"));

    await expect(purgeSessions("u1")).rejects.toThrow("db down");
  });
});
