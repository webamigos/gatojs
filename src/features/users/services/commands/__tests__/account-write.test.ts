import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockTx } = vi.hoisted(() => {
  const tx = {
    user: { updateMany: vi.fn() },
    session: { deleteMany: vi.fn() },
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

import { applyBan, applyUnban, purgeSessions } from "../account-write";

const NOW = new Date("2026-12-04T10:00:00.000Z");
const EXPIRES = new Date("2026-12-11T10:00:00.000Z");

const SUPERADMIN_BAN = {
  userId: "u1",
  reason: "chargeback abuse",
  banExpires: EXPIRES,
  now: NOW,
  actorIsSuperadmin: true,
};

const ADMIN_BAN = { ...SUPERADMIN_BAN, actorIsSuperadmin: false };

const timeline: string[] = [];

function updateCalls() {
  return [
    ...mockTx.user.updateMany.mock.calls,
    ...mockPrisma.user.updateMany.mock.calls,
  ];
}

beforeEach(() => {
  timeline.length = 0;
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
  it("returns true and purges the sessions when it updated exactly one row", async () => {
    const applied = await applyBan(SUPERADMIN_BAN);

    expect(applied).toBe(true);
    expect(mockTx.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockTx.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1" },
    });
  });

  it("runs the update and the purge inside one transaction, update first", async () => {
    await applyBan(SUPERADMIN_BAN);

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(timeline).toEqual(["update", "purge"]);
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

    expect(applied).toBe(false);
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

describe("purgeSessions", () => {
  it("deletes every session of the user", async () => {
    await expect(purgeSessions("u1")).resolves.toBeUndefined();

    expect(mockPrisma.session.deleteMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1" },
    });
  });

  it("propagates a failing delete", async () => {
    mockPrisma.session.deleteMany.mockRejectedValue(new Error("db down"));

    await expect(purgeSessions("u1")).rejects.toThrow("db down");
  });
});
