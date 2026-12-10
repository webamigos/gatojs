import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { readOrgContextForApi } from "./api-org-context";
import { logger } from "@/shared/lib/logger";
import {
  downloadHeaders,
  getObject,
  InvalidStorageKeyError,
  organizationScope,
  StorageScopeError,
  type StoredObject,
} from "@/features/storage/api";

const uploadIdSchema = z.uuid();

export type ReadUploadResult =
  | { status: 200; body: Uint8Array; headers: Record<string, string> }
  | { status: 404 };

const NOT_FOUND: ReadUploadResult = { status: 404 };

async function canReadOrganizationFile(
  organizationId: string,
): Promise<boolean> {
  const access = await readOrgContextForApi();
  return access.ok && access.context.organizationId === organizationId;
}

async function readStoredObject(upload: {
  id: string;
  organizationId: string;
  key: string;
}): Promise<StoredObject | null> {
  try {
    return await getObject(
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
  if (!isPublic && !(await canReadOrganizationFile(upload.organizationId))) {
    return NOT_FOUND;
  }
  const stored = await readStoredObject(upload);
  if (!stored) {
    return NOT_FOUND;
  }
  return {
    status: 200,
    body: stored.body,
    headers: downloadHeaders({
      fileName: upload.fileName,
      contentType: upload.mimeType,
      disposition: "inline",
      cacheability: isPublic ? "public-immutable" : "private",
    }),
  };
}
