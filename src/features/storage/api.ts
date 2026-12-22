import "server-only";
import { createScopedStorage } from "./services/scoped-storage";
import { getStorageProvider } from "./services/storage";
import type { StorageScope } from "./services/storage-key";
import { createWithoutStorageScope } from "./services/without-storage-scope";
import type {
  ObjectPage,
  ObjectStorage,
  StoredObject,
} from "./contracts/storage.types";

export {
  assertKeyInScope,
  globalScope,
  organizationScope,
  parseStorageKey,
  storageKey,
} from "./services/storage-key";
export { downloadHeaders } from "./services/download-headers";
export type { DownloadHeadersInput } from "./services/download-headers";
export type { ParsedStorageKey, StorageScope } from "./services/storage-key";
export {
  InvalidStorageKeyError,
  StorageScopeError,
} from "./services/storage-errors";
export type {
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  StoredObject,
} from "./contracts/storage.types";

export async function putObject(
  scope: StorageScope,
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<void> {
  await createScopedStorage(getStorageProvider()).putObject(
    scope,
    key,
    body,
    contentType,
  );
}

export async function getObject(
  scope: StorageScope,
  key: string,
): Promise<StoredObject | null> {
  return createScopedStorage(getStorageProvider()).getObject(scope, key);
}

export async function deleteObject(
  scope: StorageScope,
  key: string,
): Promise<void> {
  await createScopedStorage(getStorageProvider()).deleteObject(scope, key);
}

export async function listObjects(
  scope: StorageScope,
  namespace: string,
  cursor?: string,
): Promise<ObjectPage> {
  return createScopedStorage(getStorageProvider()).listObjects(
    scope,
    namespace,
    cursor,
  );
}

export async function withoutStorageScope<T>(
  reason: string,
  run: (provider: ObjectStorage) => Promise<T>,
): Promise<T> {
  return createWithoutStorageScope(getStorageProvider())(reason, run);
}
