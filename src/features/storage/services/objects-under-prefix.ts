import type {
  ListOptions,
  ObjectPage,
  ObjectStorage,
} from "../contracts/storage.types";
import { StorageScopeError } from "./storage-errors";

export async function listUnderPrefix(
  provider: ObjectStorage,
  prefix: string,
  options: ListOptions,
): Promise<ObjectPage> {
  const page = await provider.list(prefix, options);
  if (!page.items.every((item) => item.key.startsWith(prefix))) {
    throw new StorageScopeError();
  }
  return page;
}

async function firstKeysUnderPrefix(
  provider: ObjectStorage,
  prefix: string,
): Promise<string[]> {
  let cursor: string | undefined;
  do {
    const page = await listUnderPrefix(provider, prefix, { cursor });
    if (page.items.length > 0) {
      return page.items.map((item) => item.key);
    }
    if (page.cursor !== undefined && page.cursor === cursor) {
      throw new Error("The storage repeats the cursor of an empty page");
    }
    cursor = page.cursor;
  } while (cursor !== undefined);
  return [];
}

export async function deleteUnderPrefix(
  provider: ObjectStorage,
  prefix: string,
): Promise<number> {
  const deleted = new Set<string>();
  let keys = await firstKeysUnderPrefix(provider, prefix);
  while (keys.length > 0) {
    if (keys.every((key) => deleted.has(key))) {
      throw new Error("The storage still lists the objects that were deleted");
    }
    for (const key of keys) {
      await provider.delete(key);
      deleted.add(key);
    }
    // WHY: a cursor may be a position, which deletions move, so the listing starts again
    keys = await firstKeysUnderPrefix(provider, prefix);
  }
  return deleted.size;
}
