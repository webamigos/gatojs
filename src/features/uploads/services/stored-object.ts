import {
  assertKeyInScope,
  deleteObject,
  InvalidStorageKeyError,
  openObject,
  organizationScope,
  StorageScopeError,
  type StorageScope,
  type StoredObjectStream,
} from "@/features/storage/api";
import { logger } from "@/shared/lib/logger";

export interface StoredUpload {
  id: string;
  organizationId: string;
  key: string;
}

function isRejectedKey(
  { id, organizationId }: StoredUpload,
  error: unknown,
): boolean {
  const rejected =
    error instanceof InvalidStorageKeyError ||
    error instanceof StorageScopeError;
  if (rejected) {
    logger.error("upload key rejected by storage scope", {
      organizationId,
      err: error,
      uploadId: id,
    });
  }
  return rejected;
}

export function isKeyInScope(
  scope: StorageScope,
  upload: StoredUpload,
): boolean {
  try {
    assertKeyInScope(scope, upload.key);
    return true;
  } catch (error) {
    if (isRejectedKey(upload, error)) {
      return false;
    }
    throw error;
  }
}

export async function openStoredObject(
  upload: StoredUpload,
): Promise<StoredObjectStream | null> {
  try {
    return await openObject(organizationScope(upload), upload.key);
  } catch (error) {
    if (isRejectedKey(upload, error)) {
      return null;
    }
    throw error;
  }
}

export async function deleteStoredObject(
  scope: StorageScope,
  { id, organizationId, key }: StoredUpload,
  failureMessage = "upload deleteObject failed",
): Promise<void> {
  try {
    await deleteObject(scope, key);
  } catch (error) {
    logger.error(failureMessage, {
      organizationId,
      uploadId: id,
      err: error,
      key,
    });
  }
}
