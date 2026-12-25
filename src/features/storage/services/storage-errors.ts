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

export class StorageLengthError extends Error {
  name = "StorageLengthError";

  constructor() {
    super("Stream does not match its declared content length");
  }
}

export class StorageIncompleteWriteError extends Error {
  name = "StorageIncompleteWriteError";

  constructor() {
    super("Storage confirmed a write before it received the whole object");
  }
}

export class StorageObjectExistsError extends Error {
  name = "StorageObjectExistsError";

  constructor() {
    super("An object with this key already exists");
  }
}

export class StorageLinkError extends Error {
  name = "StorageLinkError";

  constructor() {
    super("Invalid storage link options");
  }
}

export class InvalidStorageConfigError extends Error {
  name = "InvalidStorageConfigError";

  constructor(message: string) {
    super(message);
  }
}
