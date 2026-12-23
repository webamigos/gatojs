import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { deleteMany } = vi.hoisted(() => ({ deleteMany: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { deleteMany } },
}));
vi.mock("@/env", () => ({ env: { CALL_LOG_RETENTION_DAYS: 30 } }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { cleanUpCallLog } from "../cleanup";

const NOW = new Date("2027-02-15T12:00:00.000Z");

function answerBatches(...batches: { count: number; ms: number }[]) {
  for (const { count, ms } of batches) {
    deleteMany.mockImplementationOnce(async () => {
      vi.advanceTimersByTime(ms);
      return { count };
    });
  }
}

beforeEach(() => {
  deleteMany
    .mockReset()
    .mockRejectedValue(new Error("one batch more than expected"));
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date", "performance"],
    now: NOW,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("cleanUpCallLog", () => {
  it.each([
    [1, "2027-02-14T12:00:00.000Z"],
    [30, "2027-01-16T12:00:00.000Z"],
    [365, "2026-02-15T12:00:00.000Z"],
  ])(
    "with %i days deletes at most 5,000 rows from before %s",
    async (retentionDays, cutoff) => {
      answerBatches({ count: 0, ms: 1 });

      await expect(cleanUpCallLog({ now: NOW, retentionDays })).resolves.toBe(
        0,
      );
      expect(deleteMany.mock.calls).toEqual([
        [{ where: { createdAt: { lt: new Date(cutoff) } }, limit: 5000 }],
      ]);
    },
  );

  it("deletes 12,000 rows in three batches with the same cutoff", async () => {
    answerBatches(
      { count: 5000, ms: 1000 },
      { count: 5000, ms: 1000 },
      { count: 2000, ms: 1000 },
    );

    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      12_000,
    );
    const batch = {
      where: { createdAt: { lt: new Date("2027-01-16T12:00:00.000Z") } },
      limit: 5000,
    };
    expect(deleteMany.mock.calls).toEqual([[batch], [batch], [batch]]);
  });

  it("starts no second batch after a batch of 30 seconds", async () => {
    answerBatches({ count: 5000, ms: 30_000 });

    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      5000,
    );
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it("starts a second batch after 29,999 ms", async () => {
    answerBatches({ count: 5000, ms: 29_999 }, { count: 3, ms: 1 });

    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      5003,
    );
  });

  it("counts the 30 seconds over all batches", async () => {
    answerBatches(
      { count: 5000, ms: 10_000 },
      { count: 5000, ms: 10_000 },
      { count: 5000, ms: 10_000 },
    );

    await expect(cleanUpCallLog({ now: NOW, retentionDays: 30 })).resolves.toBe(
      15_000,
    );
    expect(deleteMany).toHaveBeenCalledTimes(3);
  });
});
