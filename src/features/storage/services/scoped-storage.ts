import type {
  ObjectPage,
  ObjectStorage,
  StoredObject,
} from "../contracts/storage.types";
import {
  assertKeyInScope,
  namespacePrefix,
  type StorageScope,
} from "./storage-key";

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
    async deleteObject(scope: StorageScope, key: string): Promise<void> {
      assertKeyInScope(scope, key);
      await provider.delete(key);
    },
    async listObjects(
      scope: StorageScope,
      namespace: string,
      cursor?: string,
    ): Promise<ObjectPage> {
      return provider.list(namespacePrefix(scope, namespace), cursor);
    },
  };
}
