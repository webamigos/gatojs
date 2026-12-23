import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { deleteMany } = vi.hoisted(() => ({ deleteMany: vi.fn() }));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { deleteMany } },
}));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { deleteOrganizationCalls } from "../delete-organization-calls";
import { ORG_A } from "./call-log.fixture";

const BATCH = {
  where: { organizationId: "0190a000-0000-4000-8000-00000000000a" },
  limit: 5000,
};

beforeEach(() => {
  deleteMany.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("deleteOrganizationCalls", () => {
  it("deletes 12,001 rows of the organization in three statements of at most 5,000", async () => {
    deleteMany
      .mockResolvedValueOnce({ count: 5000 })
      .mockResolvedValueOnce({ count: 5000 })
      .mockResolvedValueOnce({ count: 2001 });

    await expect(deleteOrganizationCalls(ORG_A)).resolves.toBeUndefined();

    expect(deleteMany.mock.calls).toEqual([[BATCH], [BATCH], [BATCH]]);
  });

  it("goes on for hours, because the organization cannot be deleted before its rows", async () => {
    const answerAfterAnHour = (count: number) => async () => {
      vi.advanceTimersByTime(3_600_000);
      return { count };
    };
    deleteMany
      .mockImplementationOnce(answerAfterAnHour(5000))
      .mockImplementationOnce(answerAfterAnHour(5000))
      .mockImplementationOnce(answerAfterAnHour(5000))
      .mockImplementationOnce(answerAfterAnHour(0));

    await deleteOrganizationCalls(ORG_A);

    expect(deleteMany).toHaveBeenCalledTimes(4);
  });

  it("fails when a batch fails and does not start another one", async () => {
    deleteMany
      .mockResolvedValueOnce({ count: 5000 })
      .mockRejectedValueOnce(new Error("statement timeout"));

    await expect(deleteOrganizationCalls(ORG_A)).rejects.toThrow(
      "statement timeout",
    );
    expect(deleteMany).toHaveBeenCalledTimes(2);
  });
});
