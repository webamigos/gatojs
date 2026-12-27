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
} from "../contracts/storage.types";
import { cancelSourceOnFailure } from "./exact-length-write";
import { deleteUnderPrefix, listUnderPrefix } from "./objects-under-prefix";
import {
  assertKeyInScope,
  namespacePrefix,
  pathPrefix,
  type StorageScope,
} from "./storage-key";

function listingPrefix(
  scope: StorageScope,
  namespace: string,
  under: string | undefined,
): string {
  return under === undefined
    ? namespacePrefix(scope, namespace)
    : pathPrefix(scope, namespace, under);
}

export function createScopedStorage(provider: ObjectStorage) {
  return {
    async putObject(
      scope: StorageScope,
      key: string,
      body: Uint8Array,
      contentType: string,
    ): Promise<void> {
      assertKeyInScope(scope, key);
      await provider.put(key, body, contentType);
    },
    async getObject(
      scope: StorageScope,
      key: string,
    ): Promise<StoredObject | null> {
      assertKeyInScope(scope, key);
      return provider.get(key);
    },
    async putObjectStream(
      scope: StorageScope,
      key: string,
      body: ReadableStream<Uint8Array>,
      options: StreamWriteOptions,
    ): Promise<void> {
      await cancelSourceOnFailure(body, async () => {
        assertKeyInScope(scope, key);
        await provider.putStream(key, body, options);
      });
    },
    async openObject(
      scope: StorageScope,
      key: string,
    ): Promise<StoredObjectStream | null> {
      assertKeyInScope(scope, key);
      return provider.getStream(key);
    },
    async objectSize(
      scope: StorageScope,
      key: string,
    ): Promise<number | null | undefined> {
      assertKeyInScope(scope, key);
      return provider.size(key);
    },
    async deleteObject(scope: StorageScope, key: string): Promise<void> {
      assertKeyInScope(scope, key);
      await provider.delete(key);
    },
    async listObjects(
      scope: StorageScope,
      namespace: string,
      { under, cursor }: ListObjectsOptions = {},
    ): Promise<ObjectPage> {
      return listUnderPrefix(provider, listingPrefix(scope, namespace, under), {
        cursor,
      });
    },
    async deleteObjectsUnder(
      scope: StorageScope,
      namespace: string,
      path: string,
    ): Promise<number> {
      return deleteUnderPrefix(provider, pathPrefix(scope, namespace, path));
    },
    async createReadLink(
      scope: StorageScope,
      key: string,
      options: ReadLinkOptions,
    ): Promise<StorageLink> {
      assertKeyInScope(scope, key);
      return provider.readLink(key, options);
    },
    async createWriteLink(
      scope: StorageScope,
      key: string,
      options: WriteLinkOptions,
    ): Promise<StorageLink> {
      assertKeyInScope(scope, key);
      return provider.writeLink(key, options);
    },
  };
}
