import {
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type {
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  StoredObjectInfo,
} from "../contracts/storage.types";
import { isPathInside } from "./path-inside";

export class InvalidStorageKeyError extends Error {
  constructor() {
    super("Invalid object key");
    this.name = "InvalidStorageKeyError";
  }
}

export function resolveObjectPath(root: string, key: string): string {
  if (
    key.includes("\0") ||
    path.isAbsolute(key) ||
    key.split(/[\\/]/).includes("..")
  ) {
    throw new InvalidStorageKeyError();
  }
  const resolved = path.resolve(root, key);
  if (!isPathInside(root, resolved) || resolved === path.resolve(root)) {
    throw new InvalidStorageKeyError();
  }
  return resolved;
}

const LIST_PAGE_SIZE = 1000;

function assertValidPrefix(prefix: string): void {
  if (
    prefix.includes("\0") ||
    path.isAbsolute(prefix) ||
    prefix.split(/[\\/]/).includes("..")
  ) {
    throw new InvalidStorageKeyError();
  }
}

function directoryPartOf(prefix: string): string {
  return prefix.slice(0, prefix.lastIndexOf("/") + 1);
}

async function resolveListingDirectory(
  root: string,
  prefix: string,
): Promise<{ realRoot: string; directory: string } | null> {
  assertValidPrefix(prefix);
  const directoryKey = directoryPartOf(prefix);
  try {
    const realRoot = await realpath(root);
    const directory = await realpath(path.resolve(root, directoryKey));
    const info = await stat(directory);
    if (!info.isDirectory() || !isPathInside(realRoot, directory)) {
      return null;
    }
    return { realRoot, directory };
  } catch (error) {
    if (isMissingObjectError(error)) {
      return null;
    }
    throw error;
  }
}

function keyOf(realRoot: string, absolutePath: string): string {
  return path.relative(realRoot, absolutePath).split(path.sep).join("/");
}

async function collectKeys(
  realRoot: string,
  directory: string,
  prefix: string,
  into: string[],
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectKeys(realRoot, entryPath, prefix, into);
    } else if (entry.isFile()) {
      const key = keyOf(realRoot, entryPath);
      if (key.startsWith(prefix)) {
        into.push(key);
      }
    }
  }
}

function pageAfter(
  keys: string[],
  cursor: string | undefined,
): { slice: string[]; cursor: string | undefined } {
  const sorted = keys
    .filter((key) => cursor === undefined || key > cursor)
    .sort();
  const hasMore = sorted.length > LIST_PAGE_SIZE;
  return {
    slice: sorted.slice(0, LIST_PAGE_SIZE),
    cursor: hasMore ? sorted[LIST_PAGE_SIZE - 1] : undefined,
  };
}

async function listObjectsUnder(
  root: string,
  prefix: string,
  cursor: string | undefined,
): Promise<ObjectPage> {
  const location = await resolveListingDirectory(root, prefix);
  if (location === null) {
    return { items: [] };
  }
  const keys: string[] = [];
  await collectKeys(location.realRoot, location.directory, prefix, keys);
  const { slice, cursor: next } = pageAfter(keys, cursor);
  const items: StoredObjectInfo[] = [];
  for (const key of slice) {
    const info = await stat(path.join(location.realRoot, key));
    items.push({ key, lastModified: info.mtime });
  }
  return next === undefined ? { items } : { items, cursor: next };
}

async function listPrefixesUnder(
  root: string,
  prefix: string,
  cursor: string | undefined,
): Promise<PrefixPage> {
  const location = await resolveListingDirectory(root, prefix);
  if (location === null) {
    return { prefixes: [] };
  }
  const entries = await readdir(location.directory, { withFileTypes: true });
  const found = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => `${directoryPartOf(prefix)}${entry.name}/`)
    .filter((candidate) => candidate.startsWith(prefix));
  const { slice, cursor: next } = pageAfter(found, cursor);
  return next === undefined
    ? { prefixes: slice }
    : { prefixes: slice, cursor: next };
}

function isMissingObjectError(error: unknown): boolean {
  const { code } = error as NodeJS.ErrnoException;
  return code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR";
}

export function createLocalStorage(root: string): ObjectStorage {
  return {
    async put(key, body) {
      const objectPath = resolveObjectPath(root, key);
      await mkdir(path.dirname(objectPath), { recursive: true });
      await writeFile(objectPath, body);
    },
    async get(key) {
      const objectPath = resolveObjectPath(root, key);
      try {
        return { body: await readFile(objectPath), contentType: undefined };
      } catch (error) {
        if (isMissingObjectError(error)) {
          return null;
        }
        throw error;
      }
    },
    async delete(key) {
      await rm(resolveObjectPath(root, key), { force: true });
    },
    list(prefix, cursor) {
      return listObjectsUnder(root, prefix, cursor);
    },
    listPrefixes(prefix, cursor) {
      return listPrefixesUnder(root, prefix, cursor);
    },
  };
}
