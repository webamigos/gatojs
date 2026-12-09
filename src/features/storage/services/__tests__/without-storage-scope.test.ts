// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ObjectStorage } from "../../contracts/storage.types";
import { createWithoutStorageScope } from "../without-storage-scope";

const provider = { put: vi.fn() } as unknown as ObjectStorage;

describe("withoutStorageScope", () => {
  it.each(["", "   ", "\t\n"])(
    "rejects the empty reason %j and does not run the callback",
    async (reason) => {
      const run = vi.fn();

      await expect(
        createWithoutStorageScope(provider)(reason, run),
      ).rejects.toThrow("withoutStorageScope needs a reason");
      expect(run).not.toHaveBeenCalled();
    },
  );

  it("rejects with a plain Error for an empty reason", async () => {
    const error = await createWithoutStorageScope(provider)(" ", vi.fn()).catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("withoutStorageScope needs a reason");
  });

  it("hands the provider to the callback and returns its value", async () => {
    const run = vi.fn().mockResolvedValue(["orgs/org1/"]);

    const result = await createWithoutStorageScope(provider)(
      "sweep deleted organizations",
      run,
    );

    expect(result).toEqual(["orgs/org1/"]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(provider);
  });

  it("propagates a failure of the callback", async () => {
    await expect(
      createWithoutStorageScope(provider)("sweep", async () => {
        throw new Error("sweep failed");
      }),
    ).rejects.toThrow("sweep failed");
  });
});
