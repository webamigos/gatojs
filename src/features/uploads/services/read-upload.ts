import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { readOrgContextForApi } from "./api-org-context";
import { logger } from "@/shared/lib/logger";
import {
  downloadHeaders,
  InvalidStorageKeyError,
  openObject,
  organizationScope,
  StorageScopeError,
  type StoredObjectStream,
} from "@/features/storage/api";

const uploadIdSchema = z.uuid();

export type ReadUploadResult =
  | {
      status: 200;
      body: ReadableStream<Uint8Array>;
      headers: Record<string, string>;
    }
  | { status: 404 };

const NOT_FOUND: ReadUploadResult = { status: 404 };

interface UploadLocation {
  id: string;
  organizationId: string;
  key: string;
}

async function openStoredObject(
  upload: UploadLocation,
): Promise<StoredObjectStream | null> {
  try {
    return await openObject(
      organizationScope({ organizationId: upload.organizationId }),
      upload.key,
    );
  } catch (error) {
    if (
      error instanceof StorageScopeError ||
      error instanceof InvalidStorageKeyError
    ) {
      logger.error("upload key rejected by storage scope", {
        err: error,
        uploadId: upload.id,
      });
      return null;
    }
    throw error;
  }
}

async function openOrganizationObject(
  upload: UploadLocation,
): Promise<StoredObjectStream | null> {
  const access = await readOrgContextForApi();
  if (!access.ok || access.context.organizationId !== upload.organizationId) {
    return null;
  }
  return runInRequestOrganization(access.context, () =>
    openStoredObject(upload),
  );
}

export async function readUploadForDownload(
  id: string,
): Promise<ReadUploadResult> {
  if (!uploadIdSchema.safeParse(id).success) {
    return NOT_FOUND;
  }
  const upload = await withoutTenantScope(
    "upload lookup before visibility check",
    () => prisma.upload.findUnique({ where: { id } }),
  );
  if (!upload) {
    return NOT_FOUND;
  }
  const isPublic = upload.visibility === "PUBLIC";
  const stored = isPublic
    ? await openStoredObject(upload)
    : await openOrganizationObject(upload);
  if (!stored) {
    return NOT_FOUND;
  }
  return {
    status: 200,
    body: stored.body,
    headers: {
      ...downloadHeaders({
        fileName: upload.fileName,
        contentType: upload.mimeType,
        disposition: "inline",
        cacheability: isPublic ? "public-immutable" : "private",
      }),
      "Content-Length": String(stored.contentLength ?? upload.size),
    },
  };
}
