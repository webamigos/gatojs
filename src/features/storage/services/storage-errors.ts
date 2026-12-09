export class InvalidStorageKeyError extends Error {
  name = "InvalidStorageKeyError";

  constructor() {
    super("Invalid object key");
  }
}

export class StorageScopeError extends Error {
  name = "StorageScopeError";

  constructor() {
    super("Object key is outside the storage scope");
  }
}

export class InvalidStorageConfigError extends Error {
  name = "InvalidStorageConfigError";

  constructor(message: string) {
    super(message);
  }
}
