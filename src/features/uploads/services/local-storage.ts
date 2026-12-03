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
  const lexical = path.resolve(root, directoryKey);
  if (!isPathInside(root, lexical)) {
    throw new InvalidStorageKeyError();
  }
  try {
    const realRoot = await realpath(root);
    const directory = await realpath(lexical);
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

async function collectObjects(
  realRoot: string,
  directory: string,
  prefix: string,
  into: StoredObjectInfo[],
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectObjects(realRoot, entryPath, prefix, into);
    } else if (entry.isFile()) {
      const key = keyOf(realRoot, entryPath);
      if (key.startsWith(prefix)) {
        const info = await stat(entryPath);
        into.push({ key, lastModified: info.mtime });
      }
    }
  }
}

function pageAfter<T>(
  entries: T[],
  keyOfEntry: (entry: T) => string,
  cursor: string | undefined,
): { slice: T[]; cursor?: string } {
  const sorted = entries
    .filter((entry) => cursor === undefined || keyOfEntry(entry) > cursor)
    .sort((a, b) => {
      const left = keyOfEntry(a);
      const right = keyOfEntry(b);
      if (left === right) {
        return 0;
      }
      return left < right ? -1 : 1;
    });
  const slice = sorted.slice(0, LIST_PAGE_SIZE);
  const last = slice[slice.length - 1];
  if (sorted.length > LIST_PAGE_SIZE && last !== undefined) {
    return { slice, cursor: keyOfEntry(last) };
  }
  return { slice };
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
  const found: StoredObjectInfo[] = [];
  await collectObjects(location.realRoot, location.directory, prefix, found);
  const { slice, cursor: next } = pageAfter(found, (item) => item.key, cursor);
  return next === undefined ? { items: slice } : { items: slice, cursor: next };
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
  const { slice, cursor: next } = pageAfter(found, (value) => value, cursor);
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
