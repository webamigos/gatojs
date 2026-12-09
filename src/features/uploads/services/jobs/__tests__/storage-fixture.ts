import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { vi } from "vitest";
import type * as StorageApi from "@/features/storage/api";

type Api = typeof StorageApi;
type Provider = Parameters<Parameters<Api["withoutStorageScope"]>[1]>[0];

const PAGE_SIZE = 2;

function pageOf<T>(
  entries: T[],
  sortKey: (entry: T) => string,
  cursor: string | undefined,
): { slice: T[]; cursor?: string } {
  const sorted = entries
    .filter((entry) => cursor === undefined || sortKey(entry) > cursor)
    .sort((a, b) => (sortKey(a) < sortKey(b) ? -1 : 1));
  const slice = sorted.slice(0, PAGE_SIZE);
  const last = slice[slice.length - 1];
  return sorted.length > PAGE_SIZE && last !== undefined
    ? { slice, cursor: sortKey(last) }
    : { slice };
}

export function createStorageFixture() {
  let root = "";
  const listCalls: {
    scope: StorageApi.StorageScope;
    namespace: string;
    cursor: string | undefined;
  }[] = [];
  const listPrefixesCalls: { prefix: string; cursor: string | undefined }[] =
    [];
  const deletedKeys: string[] = [];
  const reasons: string[] = [];
  const hooks = { afterListPrefixes: null as null | (() => void) };

  const fixture = {
    listCalls,
    listPrefixesCalls,
    deletedKeys,
    reasons,
    hooks,
    open(): void {
      root = mkdtempSync(join(tmpdir(), "uploads-jobs-"));
      vi.stubEnv("STORAGE_PROVIDER", "local");
      vi.stubEnv("STORAGE_LOCAL_PATH", root);
    },
    close(): void {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    },
    reset(): void {
      for (const entry of readdirSync(root)) {
        rmSync(join(root, entry), { recursive: true, force: true });
      }
      listCalls.length = 0;
      listPrefixesCalls.length = 0;
      deletedKeys.length = 0;
      reasons.length = 0;
      hooks.afterListPrefixes = null;
    },
    seed(key: string, lastModified: Date): void {
      const file = join(root, key);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, "x");
      utimesSync(file, lastModified, lastModified);
    },
    keys(): string[] {
      return readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name)
            .slice(root.length + 1)
            .split("\\")
            .join("/"),
        )
        .sort();
    },
  };

  function pagedProvider(provider: Provider): Provider {
    return {
      ...provider,
      async list(prefix, cursor) {
        const all = await provider.list(prefix);
        const result = pageOf(all.items, (item) => item.key, cursor);
        return {
          items: result.slice,
          ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
        };
      },
      async listPrefixes(prefix, cursor) {
        listPrefixesCalls.push({ prefix, cursor });
        const all = await provider.listPrefixes(prefix);
        const result = pageOf(all.prefixes, (entry) => entry, cursor);
        hooks.afterListPrefixes?.();
        return {
          prefixes: result.slice,
          ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
        };
      },
      async delete(key) {
        deletedKeys.push(key);
        await provider.delete(key);
      },
    };
  }

  return {
    ...fixture,
    storageApi(actual: Api): Api {
      return {
        ...actual,
        async listObjects(scope, namespace, cursor) {
          listCalls.push({ scope, namespace, cursor });
          const all = await actual.listObjects(scope, namespace);
          const result = pageOf(all.items, (item) => item.key, cursor);
          return {
            items: result.slice,
            ...(result.cursor === undefined ? {} : { cursor: result.cursor }),
          };
        },
        async deleteObject(scope, key) {
          await actual.deleteObject(scope, key);
          deletedKeys.push(key);
        },
        withoutStorageScope(reason, run) {
          reasons.push(reason);
          return actual.withoutStorageScope(reason, (provider) =>
            run(pagedProvider(provider)),
          );
        },
      };
    },
  };
}

export type StorageFixture = ReturnType<typeof createStorageFixture>;
