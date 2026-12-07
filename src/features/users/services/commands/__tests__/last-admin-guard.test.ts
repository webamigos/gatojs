import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockTx } = vi.hoisted(() => ({
  mockTx: {
    $executeRaw: vi.fn(),
    user: { count: vi.fn() },
  },
}));

import { lockAdminSet, remainingActiveAdmins } from "../last-admin-guard";

const NOW = new Date("2026-12-04T10:00:00.000Z");

type Tx = Parameters<typeof lockAdminSet>[0];

beforeEach(() => {
  mockTx.$executeRaw.mockReset();
  mockTx.user.count.mockReset();
  mockTx.$executeRaw.mockResolvedValue(0);
  mockTx.user.count.mockResolvedValue(2);
});

describe("lockAdminSet", () => {
  it("runs one transaction scoped advisory lock statement", async () => {
    await lockAdminSet(mockTx as unknown as Tx);

    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings] = mockTx.$executeRaw.mock.calls[0] as [string[]];
    expect(strings.join("")).toContain("pg_advisory_xact_lock");
  });

  it("uses the same lock key on every call", async () => {
    await lockAdminSet(mockTx as unknown as Tx);
    await lockAdminSet(mockTx as unknown as Tx);

    expect(mockTx.$executeRaw.mock.calls[1]).toEqual(
      mockTx.$executeRaw.mock.calls[0],
    );
  });

  it("propagates a failing lock", async () => {
    mockTx.$executeRaw.mockRejectedValue(new Error("lock failed"));

    await expect(lockAdminSet(mockTx as unknown as Tx)).rejects.toThrow(
      "lock failed",
    );
  });
});

describe("remainingActiveAdmins", () => {
  it("returns the number the count query reports", async () => {
    mockTx.user.count.mockResolvedValue(3);

    expect(
      await remainingActiveAdmins(mockTx as unknown as Tx, {
        excludeUserId: "u1",
        now: NOW,
      }),
    ).toBe(3);
  });

  it("returns zero when nobody else is an active admin", async () => {
    mockTx.user.count.mockResolvedValue(0);

    expect(
      await remainingActiveAdmins(mockTx as unknown as Tx, {
        excludeUserId: "u1",
        now: NOW,
      }),
    ).toBe(0);
  });

  it("queries once, excluding the given user and evaluating suspension at the given time", async () => {
    await remainingActiveAdmins(mockTx as unknown as Tx, {
      excludeUserId: "u-excluded",
      now: NOW,
    });

    expect(mockTx.user.count).toHaveBeenCalledTimes(1);
    const serialized = JSON.stringify(mockTx.user.count.mock.calls[0]);
    expect(serialized).toContain("u-excluded");
    expect(serialized).toContain("2026-12-04T10:00:00.000Z");
  });

  it("counts exactly the global admin roles: admin or superadmin, never a substring match", async () => {
    await remainingActiveAdmins(mockTx as unknown as Tx, {
      excludeUserId: "u1",
      now: NOW,
    });

    expect(mockTx.user.count.mock.calls[0]?.[0]?.where).toMatchObject({
      role: { in: ["admin", "superadmin"] },
    });
  });

  it("propagates a failing count", async () => {
    mockTx.user.count.mockRejectedValue(new Error("count failed"));

    await expect(
      remainingActiveAdmins(mockTx as unknown as Tx, {
        excludeUserId: "u1",
        now: NOW,
      }),
    ).rejects.toThrow("count failed");
  });
});
