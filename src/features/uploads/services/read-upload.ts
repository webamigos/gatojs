import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { readOrgContextForApi } from "@/shared/lib/auth/api-org-context";
import { openStoredObject, type StoredUpload } from "./stored-object";
import {
  downloadHeaders,
  organizationScope,
  type StoredObjectStream,
} from "@/features/storage/api";

const uploadIdSchema = z.uuid();

export type ReadUploadResult =
  | (StoredObjectStream & { status: 200; headers: Record<string, string> })
  | { status: 404 };

const NOT_FOUND: ReadUploadResult = { status: 404 };

async function openOrganizationObject(
  upload: StoredUpload,
): Promise<StoredObjectStream | null> {
  const access = await readOrgContextForApi();
  if (!access.ok || access.context.organizationId !== upload.organizationId) {
    return null;
  }
  return runInRequestOrganization(access.context, () =>
    openStoredObject(organizationScope(upload), upload),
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
  if (!upload || upload.visibility === "SERVER") {
    return NOT_FOUND;
  }
  const isPublic = upload.visibility === "PUBLIC";
  const stored = isPublic
    ? await openStoredObject(organizationScope(upload), upload)
    : await openOrganizationObject(upload);
  if (!stored) {
    return NOT_FOUND;
  }
  return {
    ...stored,
    status: 200,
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
