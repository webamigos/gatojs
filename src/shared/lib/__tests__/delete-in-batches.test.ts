import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteInBatches } from "../delete-in-batches";

const deleteBatch = vi.fn<(limit: number) => Promise<{ count: number }>>();
const shouldContinue = vi.fn<() => boolean>();

function answerCounts(...counts: number[]): void {
  for (const count of counts) {
    deleteBatch.mockResolvedValueOnce({ count });
  }
}

beforeEach(() => {
  deleteBatch
    .mockReset()
    .mockRejectedValue(new Error("one batch more than expected"));
  shouldContinue.mockReset().mockReturnValue(true);
});

describe("deleteInBatches", () => {
  it("deletes full batches until a short one and returns the sum", async () => {
    answerCounts(5000, 5000, 12);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(10012);
    expect(deleteBatch.mock.calls).toEqual([[5000], [5000], [5000]]);
  });

  it("stops after one batch when there is nothing to delete", async () => {
    answerCounts(0);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(0);
    expect(deleteBatch.mock.calls).toEqual([[5000]]);
  });

  it("asks once more after a last batch that was exactly full", async () => {
    answerCounts(5000, 0);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(5000);
    expect(deleteBatch).toHaveBeenCalledTimes(2);
  });

  it("uses the given batch size", async () => {
    answerCounts(2, 1);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 2, shouldContinue }),
    ).toBe(3);
    expect(deleteBatch.mock.calls).toEqual([[2], [2]]);
  });

  it("returns the first count when it may not go on to the second batch", async () => {
    answerCounts(5000);
    shouldContinue.mockReturnValueOnce(true).mockReturnValue(false);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(5000);
    expect(deleteBatch).toHaveBeenCalledTimes(1);
  });

  it("deletes nothing when it may not start", async () => {
    shouldContinue.mockReturnValue(false);

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(0);
    expect(deleteBatch).not.toHaveBeenCalled();
  });

  it("passes on an error of the check before the second batch", async () => {
    answerCounts(5000);
    shouldContinue.mockReturnValueOnce(true).mockImplementation(() => {
      throw new Error("worker stops");
    });

    await expect(
      deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).rejects.toThrow("worker stops");
    expect(deleteBatch).toHaveBeenCalledTimes(1);
  });

  it("returns the sum when the check would fail only after the last batch", async () => {
    answerCounts(12);
    shouldContinue.mockReturnValueOnce(true).mockImplementation(() => {
      throw new Error("worker stops");
    });

    expect(
      await deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).toBe(12);
  });

  it("passes on the error of a failed batch and does not try it again", async () => {
    answerCounts(5000);
    deleteBatch.mockRejectedValueOnce(new Error("the batch failed"));

    await expect(
      deleteInBatches(deleteBatch, { batchSize: 5000, shouldContinue }),
    ).rejects.toThrow("the batch failed");
    expect(deleteBatch).toHaveBeenCalledTimes(2);
  });
});
