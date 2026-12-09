import { describe, expect, it } from "vitest";
import { InvalidStorageKeyError, StorageScopeError } from "../storage-errors";

describe("storage errors", () => {
  it("InvalidStorageKeyError is an Error named InvalidStorageKeyError with the fixed message", () => {
    const error = new InvalidStorageKeyError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("InvalidStorageKeyError");
    expect(error.message).toBe("Invalid object key");
  });

  it("StorageScopeError is an Error named StorageScopeError with the fixed message", () => {
    const error = new StorageScopeError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("StorageScopeError");
    expect(error.message).toBe("Object key is outside the storage scope");
  });

  it("the two error classes are distinct", () => {
    expect(new StorageScopeError()).not.toBeInstanceOf(InvalidStorageKeyError);
    expect(new InvalidStorageKeyError()).not.toBeInstanceOf(StorageScopeError);
  });
});
