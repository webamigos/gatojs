import { randomUUID } from "node:crypto";
import type { Dirent, Stats } from "node:fs";
import {
  type FileHandle,
  link,
  mkdir,
  open,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { logger } from "@/shared/lib/logger";
import type {
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  StoredObjectInfo,
  StoredObjectStream,
} from "../contracts/storage.types";
import { writeExactLength } from "./exact-length-write";
import {
  linkLifetime,
  readLinkTo,
  writeLinkLifetime,
  writeLinkTo,
} from "./link-options";
import { isPathInside } from "./path-inside";
import { StorageObjectExistsError } from "./storage-errors";
import { toNodeStream, toWebStream } from "./web-stream";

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
const TEMPORARY_NAME =
  /^\.gato-write-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function temporaryPathNextTo(objectPath: string): string {
  return path.join(path.dirname(objectPath), `.gato-write-${randomUUID()}`);
}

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

interface DirectoryLocation {
  realRoot: string;
  directory: string;
}

async function resolveDirectory(
  root: string,
  directoryPath: string,
): Promise<DirectoryLocation | null> {
  try {
    const realRoot = await realpath(root);
    const directory = await realpath(directoryPath);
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

async function resolveListingDirectory(
  root: string,
  prefix: string,
): Promise<DirectoryLocation | null> {
  assertValidPrefix(prefix);
  return resolveDirectory(root, path.resolve(root, directoryPartOf(prefix)));
}

function keyOf(realRoot: string, absolutePath: string): string {
  return path.relative(realRoot, absolutePath).split(path.sep).join("/");
}

async function entriesUnlessRemoved(directory: string): Promise<Dirent[]> {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function collectKeys(
  realRoot: string,
  directory: string,
  prefix: string,
  into: string[],
): Promise<void> {
  const entries = await entriesUnlessRemoved(directory);
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectKeys(realRoot, entryPath, prefix, into);
    } else if (entry.isFile() && !TEMPORARY_NAME.test(entry.name)) {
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

async function* temporaryFilesIn(directory: string): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* temporaryFilesIn(entryPath);
    } else if (entry.isFile() && TEMPORARY_NAME.test(entry.name)) {
      yield entryPath;
    }
  }
}

async function deleteStaleWritesUnder(
  root: string,
  olderThan: Date,
): Promise<number> {
  const location = await resolveDirectory(root, root);
  if (location === null) {
    return 0;
  }
  let deleted = 0;
  for await (const file of temporaryFilesIn(location.directory)) {
    const info = await statUnlessRemoved(file);
    if (info !== null && info.mtime < olderThan) {
      await rm(file, { force: true });
      deleted += 1;
    }
  }
  return deleted;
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
    const info = await statUnlessRemoved(path.join(location.realRoot, key));
    if (info !== null) {
      items.push({ key, lastModified: info.mtime, size: info.size });
    }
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
  const entries = await entriesUnlessRemoved(location.directory);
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

async function removeTemporaryFile(temporaryPath: string): Promise<void> {
  try {
    await rm(temporaryPath, { force: true });
  } catch (error) {
    logger.error("[STORAGE] Failed to remove a temporary file", {
      path: temporaryPath,
      err: error,
    });
  }
}

async function linkToFreeName(
  temporaryPath: string,
  objectPath: string,
): Promise<void> {
  try {
    await link(temporaryPath, objectPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new StorageObjectExistsError();
    }
    throw error;
  }
  await removeTemporaryFile(temporaryPath);
}

async function writeThenPlace(
  objectPath: string,
  content: Uint8Array | Readable,
  place: (temporaryPath: string, objectPath: string) => Promise<void>,
  onFailure?: (error: unknown) => void,
): Promise<void> {
  await mkdir(path.dirname(objectPath), { recursive: true });
  const temporaryPath = temporaryPathNextTo(objectPath);
  try {
    await writeFile(temporaryPath, content);
    await place(temporaryPath, objectPath);
  } catch (error) {
    onFailure?.(error);
    await removeTemporaryFile(temporaryPath);
    throw error;
  }
}

async function statUnlessRemoved(file: string): Promise<Stats | null> {
  try {
    return await stat(file);
  } catch (error) {
    if (isMissingObjectError(error)) {
      return null;
    }
    throw error;
  }
}

async function sizeOnDisk(objectPath: string): Promise<number | null> {
  const info = await statUnlessRemoved(objectPath);
  return info?.isFile() ? info.size : null;
}

async function writeToFreeName(
  objectPath: string,
  body: ReadableStream<Uint8Array>,
  onFailure: (error: unknown) => void,
): Promise<void> {
  if ((await sizeOnDisk(objectPath)) !== null) {
    throw new StorageObjectExistsError();
  }
  await writeThenPlace(
    objectPath,
    toNodeStream(body),
    linkToFreeName,
    onFailure,
  );
}

const localStorages = new WeakSet<ObjectStorage>();

export function isLocalStorage(storage: ObjectStorage): boolean {
  return localStorages.has(storage);
}

async function fileSize(handle: FileHandle): Promise<number | null> {
  const info = await handle.stat();
  return info.isFile() ? info.size : null;
}

async function openFileStream(
  objectPath: string,
): Promise<StoredObjectStream | null> {
  const handle = await open(objectPath, "r");
  let contentLength: number | null = null;
  try {
    contentLength = await fileSize(handle);
  } finally {
    if (contentLength === null) {
      await handle.close();
    }
  }
  if (contentLength === null) {
    return null;
  }
  return {
    body: toWebStream(handle.createReadStream()),
    contentType: undefined,
    contentLength,
  };
}

export function createLocalStorage(root: string): ObjectStorage {
  const storage: ObjectStorage = {
    async put(key, body) {
      await writeThenPlace(resolveObjectPath(root, key), body, rename);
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
    async putStream(key, body, options) {
      await writeExactLength(body, options, async (exactBody, upload) => {
        const objectPath = resolveObjectPath(root, key);
        const onFailure = (error: unknown) => upload.abort(error);
        if (options.ifAbsent) {
          await writeToFreeName(objectPath, exactBody, onFailure);
        } else {
          await writeThenPlace(
            objectPath,
            toNodeStream(exactBody),
            rename,
            onFailure,
          );
        }
      });
    },
    async getStream(key) {
      const objectPath = resolveObjectPath(root, key);
      try {
        return await openFileStream(objectPath);
      } catch (error) {
        if (isMissingObjectError(error)) {
          return null;
        }
        throw error;
      }
    },
    async size(key) {
      return sizeOnDisk(resolveObjectPath(root, key));
    },
    async delete(key) {
      await rm(resolveObjectPath(root, key), { force: true });
    },
    list(prefix, options) {
      return listObjectsUnder(root, prefix, options?.cursor);
    },
    listPrefixes(prefix, options) {
      return listPrefixesUnder(root, prefix, options?.cursor);
    },
    async readLink(key, options) {
      const lifetime = linkLifetime(options);
      const { localLinkUrl } = await import("./local-link-url");
      const url = localLinkUrl({
        direction: "read",
        key,
        expiresAt: lifetime.expiresAt,
      });
      return readLinkTo(url, lifetime);
    },
    async writeLink(key, options) {
      const lifetime = writeLinkLifetime(options);
      const { contentType, maxBytes } = options;
      const { localLinkUrl } = await import("./local-link-url");
      const url = localLinkUrl({
        direction: "write",
        key,
        expiresAt: lifetime.expiresAt,
        contentType,
        maxBytes,
      });
      return writeLinkTo(url, lifetime, contentType);
    },
    deleteStaleWrites(olderThan) {
      return deleteStaleWritesUnder(root, olderThan);
    },
  };
  localStorages.add(storage);
  return storage;
}
