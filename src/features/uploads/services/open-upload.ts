import { organizationScope } from "@/features/storage/api";
import { isId } from "@/shared/lib/ids";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type {
  OpenUploadResult,
  ServerUploadContext,
} from "../contracts/server-upload.types";
import { openStoredObject, type StoredUpload } from "./stored-object";
import { uploadResponse } from "./upload-response";

class UploadUnreadableError extends Error {
  name = "UploadUnreadableError";

  constructor() {
    super("The storage could not open the file");
  }
}

function failureOf(error: unknown): { errorName?: string; errorCode?: string } {
  if (!(error instanceof Error)) {
    return {};
  }
  const { name, code } = error as NodeJS.ErrnoException;
  return { errorName: name, errorCode: code };
}

async function openFile(
  { organizationId }: ServerUploadContext,
  upload: StoredUpload,
) {
  try {
    return await openStoredObject(
      organizationScope({ organizationId }),
      upload,
    );
  } catch (error) {
    // WHY: an S3 error carries the access key id and the signed request in its fields, so the
    // caller gets an own error and the log only the name and the code.
    logger.error("upload openObject failed", {
      organizationId,
      uploadId: upload.id,
      ...failureOf(error),
    });
    throw new UploadUnreadableError();
  }
}

export async function openUpload(
  context: ServerUploadContext,
  id: string,
): Promise<OpenUploadResult> {
  const { organizationId } = context;
  const upload = isId(id)
    ? await prisma.upload.findFirst({ where: { id, organizationId } })
    : null;
  const stored = upload && (await openFile(context, upload));
  return stored
    ? { ok: true, upload: uploadResponse(upload), body: stored.body }
    : { ok: false, code: "uploads.not-found" };
}
