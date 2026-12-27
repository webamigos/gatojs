import type * as StorageApi from "@/features/storage/api";
import type { useInMemoryStorage } from "@/features/storage/testing";

type Api = typeof StorageApi;
type Provider = Parameters<Parameters<Api["withoutStorageScope"]>[1]>[0];
type InMemory = ReturnType<typeof useInMemoryStorage>;

export function createStorageRecorder() {
  let memory: InMemory | undefined;
  const listCalls: {
    scope: StorageApi.StorageScope;
    namespace: string;
    cursor: string | undefined;
  }[] = [];
  const listPrefixesCalls: { prefix: string; cursor: string | undefined }[] =
    [];
  const deletedKeys: string[] = [];
  const staleWriteLimits: Date[] = [];
  const reasons: string[] = [];
  const hooks = { afterListPrefixes: null as null | (() => void) };
  const staleWrites = { removed: 0, failure: null as Error | null };

  function current(): InMemory {
    if (memory === undefined) {
      throw new Error("the storage recorder is not open");
    }
    return memory;
  }

  function recordingProvider(provider: Provider): Provider {
    return {
      ...provider,
      async listPrefixes(prefix, options) {
        listPrefixesCalls.push({ prefix, cursor: options?.cursor });
        const page = await provider.listPrefixes(prefix, options);
        hooks.afterListPrefixes?.();
        return page;
      },
      async deleteStaleWrites(olderThan) {
        staleWriteLimits.push(olderThan);
        if (staleWrites.failure !== null) {
          throw staleWrites.failure;
        }
        return staleWrites.removed;
      },
      async delete(key) {
        deletedKeys.push(key);
        await provider.delete(key);
      },
    };
  }

  return {
    listCalls,
    listPrefixesCalls,
    deletedKeys,
    staleWriteLimits,
    reasons,
    hooks,
    staleWrites,
    open(next: InMemory): void {
      memory = next;
      listCalls.length = 0;
      listPrefixesCalls.length = 0;
      deletedKeys.length = 0;
      staleWriteLimits.length = 0;
      reasons.length = 0;
      hooks.afterListPrefixes = null;
      staleWrites.removed = 0;
      staleWrites.failure = null;
    },
    close(): void {
      memory?.reset();
      memory = undefined;
    },
    seed(key: string, lastModified: Date): void {
      current().storage.seed(key, lastModified);
    },
    keys(): string[] {
      return current().storage.keys();
    },
    storageApi(actual: Api): Api {
      return {
        ...actual,
        async listObjects(scope, namespace, options) {
          listCalls.push({ scope, namespace, cursor: options?.cursor });
          return actual.listObjects(scope, namespace, options);
        },
        async deleteObject(scope, key) {
          await actual.deleteObject(scope, key);
          deletedKeys.push(key);
        },
        withoutStorageScope(reason, run) {
          reasons.push(reason);
          return actual.withoutStorageScope(reason, (provider) =>
            run(recordingProvider(provider)),
          );
        },
      };
    },
  };
}

export type StorageRecorder = ReturnType<typeof createStorageRecorder>;
