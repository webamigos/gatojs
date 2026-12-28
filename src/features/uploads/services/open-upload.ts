import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type {
  OpenUploadResult,
  ServerUploadContext,
} from "../contracts/server-upload.types";
import { openStoredObject } from "./stored-object";
import { uploadResponse } from "./upload-response";

export async function openUpload(
  { organizationId }: ServerUploadContext,
  id: string,
): Promise<OpenUploadResult> {
  const upload = isId(id)
    ? await prisma.upload.findFirst({ where: { id, organizationId } })
    : null;
  const stored = upload && (await openStoredObject(upload));
  return stored
    ? { ok: true, upload: uploadResponse(upload), body: stored.body }
    : { ok: false, code: "uploads.not-found" };
}
