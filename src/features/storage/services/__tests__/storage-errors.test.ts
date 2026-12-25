import { describe, expect, it } from "vitest";
import {
  InvalidStorageKeyError,
  StorageIncompleteWriteError,
  StorageLengthError,
  StorageScopeError,
} from "../storage-errors";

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

  it("StorageLengthError is an Error with the fixed message", () => {
    const error = new StorageLengthError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("StorageLengthError");
    expect(error.message).toBe(
      "Stream does not match its declared content length",
    );
  });

  it("StorageIncompleteWriteError is an Error with the fixed message", () => {
    const error = new StorageIncompleteWriteError();
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(StorageLengthError);
    expect(error.name).toBe("StorageIncompleteWriteError");
    expect(error.message).toBe(
      "Storage confirmed a write before it received the whole object",
    );
  });

  it("the two error classes are distinct", () => {
    expect(new StorageScopeError()).not.toBeInstanceOf(InvalidStorageKeyError);
    expect(new InvalidStorageKeyError()).not.toBeInstanceOf(StorageScopeError);
  });
});
