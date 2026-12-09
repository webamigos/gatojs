import type { ObjectStorage } from "../contracts/storage.types";

export function createWithoutStorageScope(provider: ObjectStorage) {
  return async function withoutStorageScope<T>(
    reason: string,
    run: (provider: ObjectStorage) => Promise<T>,
  ): Promise<T> {
    if (reason.trim() === "") {
      throw new Error("withoutStorageScope needs a reason");
    }
    return run(provider);
  };
}
