import { env, type CoreEnv } from "@/env";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type {
  ObjectPage,
  ObjectStorage,
  PrefixPage,
  StorageEnv,
  StoredObject,
} from "../contracts/storage.types";
import { createLocalStorage } from "./local-storage";
import { createS3Storage } from "./s3-storage";
import { InvalidStorageConfigError } from "./storage-errors";
import { resolveStorageEnv } from "./storage-env";

export type { StoredObject } from "../contracts/storage.types";

export function createObjectStorage(config: StorageEnv): ObjectStorage {
  if (config.STORAGE_PROVIDER === "local") {
    return createLocalStorage(config.STORAGE_LOCAL_PATH);
  }
  return createS3Storage(config);
}

let cachedStorage: ObjectStorage | undefined;

export function getStorageProvider(): ObjectStorage {
  if (cachedStorage) {
    return cachedStorage;
  }
  if (!isModuleEnabled("storage")) {
    throw new InvalidStorageConfigError("storage module is disabled");
  }
  const resolved = resolveStorageEnv(process.env, process.cwd());
  if (!resolved.ok) {
    throw new InvalidStorageConfigError(
      resolved.issues
        .map((issue) => `${issue.name}: ${issue.message}`)
        .join("; "),
    );
  }
  cachedStorage = createObjectStorage(resolved.env);
  return cachedStorage;
}

let cachedRawStorage: ObjectStorage | undefined;

function rawStorage(): ObjectStorage {
  cachedRawStorage ??= createObjectStorage(env as CoreEnv & StorageEnv);
  return cachedRawStorage;
}

export async function putObject(
  key: string,
  body: Uint8Array,
  contentType: string,
): Promise<void> {
  await rawStorage().put(key, body, contentType);
}

export async function getObject(key: string): Promise<StoredObject | null> {
  return rawStorage().get(key);
}

export async function deleteObject(key: string): Promise<void> {
  await rawStorage().delete(key);
}

export async function listObjects(
  prefix: string,
  cursor?: string,
): Promise<ObjectPage> {
  return rawStorage().list(prefix, cursor);
}

export async function listObjectPrefixes(
  prefix: string,
  cursor?: string,
): Promise<PrefixPage> {
  return rawStorage().listPrefixes(prefix, cursor);
}
