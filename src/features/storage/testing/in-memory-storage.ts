import type {
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  StoredObject,
} from "../contracts/storage.types";
import { writeExactLength } from "../services/exact-length-write";
import {
  linkLifetime,
  readLinkTo,
  writeLinkLifetime,
  writeLinkTo,
} from "../services/link-options";
import { StorageObjectExistsError } from "../services/storage-errors";

const DEFAULT_PAGE_SIZE = 2;
const LINK_ORIGIN = "https://storage.invalid/";

type Entry = { object: StoredObject; lastModified: Date };

export type InMemoryStorage = ObjectStorage & {
  seed(key: string, lastModified: Date): void;
  keys(): string[];
};

function paginate<T>(
  sorted: T[],
  pageSize: number,
  cursor: string | undefined,
  cursorOf: (item: T) => string,
): { page: T[]; cursor?: string } {
  const remaining =
    cursor === undefined
      ? sorted
      : sorted.filter((item) => cursorOf(item) > cursor);
  const page = remaining.slice(0, pageSize);
  const last = page.at(-1);
  if (remaining.length > pageSize && last !== undefined) {
    return { page, cursor: cursorOf(last) };
  }
  return { page };
}

async function collect(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(body).arrayBuffer());
}

function streamOf(content: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(content));
      controller.close();
    },
  });
}

export function createInMemoryStorage(options?: {
  pageSize?: number;
}): InMemoryStorage {
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const entries = new Map<string, Entry>();

  function sortedKeys(): string[] {
    return [...entries.keys()].sort();
  }

  return {
    async put(key, body, contentType) {
      entries.set(key, {
        object: { body: new Uint8Array(body), contentType },
        lastModified: new Date(),
      });
    },
    async get(key) {
      const entry = entries.get(key);
      if (!entry) {
        return null;
      }
      return {
        body: new Uint8Array(entry.object.body),
        contentType: entry.object.contentType,
      };
    },
    async putStream(key, body, options) {
      const refuseTakenKey = () => {
        if (options.ifAbsent && entries.has(key)) {
          throw new StorageObjectExistsError();
        }
      };
      await writeExactLength(body, options, async (exactBody) => {
        refuseTakenKey();
        const received = await collect(exactBody);
        refuseTakenKey();
        entries.set(key, {
          object: { body: received, contentType: options.contentType },
          lastModified: new Date(),
        });
      });
    },
    async getStream(key) {
      const entry = entries.get(key);
      if (!entry) {
        return null;
      }
      return {
        body: streamOf(entry.object.body),
        contentType: entry.object.contentType,
        contentLength: entry.object.body.byteLength,
      };
    },
    async size(key) {
      return entries.get(key)?.object.body.byteLength ?? null;
    },
    async delete(key) {
      entries.delete(key);
    },
    async list(prefix, options): Promise<ObjectPage> {
      const keys = sortedKeys().filter((key) => key.startsWith(prefix));
      const { page, cursor: next } = paginate(
        keys,
        pageSize,
        options?.cursor,
        (key) => key,
      );
      return {
        items: page.map((key) => {
          const { object, lastModified } = entries.get(key)!;
          return { key, lastModified, size: object.body.byteLength };
        }),
        cursor: next,
      };
    },
    async listPrefixes(prefix, options): Promise<PrefixPage> {
      const prefixes = new Set<string>();
      for (const key of sortedKeys()) {
        if (!key.startsWith(prefix)) {
          continue;
        }
        const slash = key.indexOf("/", prefix.length);
        if (slash !== -1) {
          prefixes.add(key.slice(0, slash + 1));
        }
      }
      const { page, cursor: next } = paginate(
        [...prefixes].sort(),
        pageSize,
        options?.cursor,
        (item) => item,
      );
      return { prefixes: page, cursor: next };
    },
    async readLink(key, options) {
      return readLinkTo(`${LINK_ORIGIN}${key}`, linkLifetime(options));
    },
    async writeLink(key, options) {
      return writeLinkTo(
        `${LINK_ORIGIN}${key}`,
        writeLinkLifetime(options),
        options.contentType,
      );
    },
    async deleteStaleWrites() {
      return 0;
    },
    seed(key, lastModified) {
      entries.set(key, {
        object: { body: new Uint8Array(), contentType: undefined },
        lastModified,
      });
    },
    keys: sortedKeys,
  };
}
