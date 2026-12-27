import "server-only";
import { cancelSourceOnFailure } from "./services/exact-length-write";
import { createScopedStorage } from "./services/scoped-storage";
import { getStorageProvider } from "./services/storage";
import type { StorageScope } from "./services/storage-key";
import { createWithoutStorageScope } from "./services/without-storage-scope";
import type {
  ListObjectsOptions,
  ObjectPage,
  ObjectStorage,
  ReadLinkOptions,
  StorageLink,
  StoredObject,
  StoredObjectStream,
  StreamWriteOptions,
  WriteLinkOptions,
} from "./contracts/storage.types";

export {
  assertKeyInScope,
  globalScope,
  organizationScope,
  parseStorageKey,
  storageKey,
} from "./services/storage-key";
export { streamToCaller } from "./services/answer-stream";
export { downloadHeaders } from "./services/download-headers";
export type { DownloadHeadersInput } from "./services/download-headers";
export type { ParsedStorageKey, StorageScope } from "./services/storage-key";
export {
  InvalidStorageKeyError,
  StorageIncompleteWriteError,
  StorageLengthError,
  StorageLinkError,
  StorageObjectExistsError,
  StorageScopeError,
} from "./services/storage-errors";
export type {
  ListObjectsOptions,
  ListOptions,
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  ReadLinkOptions,
  StorageLink,
  StoredObject,
  StoredObjectInfo,
  StoredObjectStream,
  StreamWriteOptions,
  WriteLinkOptions,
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

export async function putObjectStream(
  scope: StorageScope,
  key: string,
  body: ReadableStream<Uint8Array>,
  options: StreamWriteOptions,
): Promise<void> {
  await cancelSourceOnFailure(body, () =>
    createScopedStorage(getStorageProvider()).putObjectStream(
      scope,
      key,
      body,
      options,
    ),
  );
}

export async function openObject(
  scope: StorageScope,
  key: string,
): Promise<StoredObjectStream | null> {
  return createScopedStorage(getStorageProvider()).openObject(scope, key);
}

export async function objectSize(
  scope: StorageScope,
  key: string,
): Promise<number | null | undefined> {
  return createScopedStorage(getStorageProvider()).objectSize(scope, key);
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
  options?: ListObjectsOptions,
): Promise<ObjectPage> {
  return createScopedStorage(getStorageProvider()).listObjects(
    scope,
    namespace,
    options,
  );
}

export async function deleteObjectsUnder(
  scope: StorageScope,
  namespace: string,
  path: string,
): Promise<number> {
  return createScopedStorage(getStorageProvider()).deleteObjectsUnder(
    scope,
    namespace,
    path,
  );
}

export async function createReadLink(
  scope: StorageScope,
  key: string,
  options: ReadLinkOptions = {},
): Promise<StorageLink> {
  return createScopedStorage(getStorageProvider()).createReadLink(
    scope,
    key,
    options,
  );
}

export async function createWriteLink(
  scope: StorageScope,
  key: string,
  options: WriteLinkOptions,
): Promise<StorageLink> {
  return createScopedStorage(getStorageProvider()).createWriteLink(
    scope,
    key,
    options,
  );
}

export async function withoutStorageScope<T>(
  reason: string,
  run: (provider: ObjectStorage) => Promise<T>,
): Promise<T> {
  return createWithoutStorageScope(getStorageProvider())(reason, run);
}
