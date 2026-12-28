import { z } from "zod";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { saveUploadSchema } from "../contracts/server-upload.schemas";
import type {
  SaveUploadErrorCode,
  SaveUploadInput,
  SaveUploadOptions,
  SaveUploadResult,
  ServerUploadContext,
  UploadTransaction,
} from "../contracts/server-upload.types";
import { storeUpload, UploadAbortedError } from "./store-upload";
import { contentOfBody, contentOfBytes } from "./upload-content";
import { isJob } from "./upload-origin";

const inputWithStream = z.object({
  content: z.object({ stream: z.instanceof(ReadableStream) }),
});

function cancelStreamOf(input: unknown): void {
  const stream = inputWithStream.safeParse(input).data?.content.stream;
  if (stream && !stream.locked) {
    // WHY: the answer is already decided; a source that fails to cancel changes nothing.
    stream.cancel().catch(() => undefined);
  }
}

function callerSignal(
  context: ServerUploadContext,
  signal: AbortSignal | undefined,
): AbortSignal {
  return AbortSignal.any([
    ...(signal ? [signal] : []),
    ...(isJob(context) ? [context.signal] : []),
  ]);
}

// WHY: the tenant guard refuses a query for another organization, so this runs before a file is
// written to the folder of that organization.
async function refusalBeforeWrite(
  database: Pick<UploadTransaction, "organization" | "upload">,
  organizationId: string,
  id: string | undefined,
): Promise<SaveUploadErrorCode | null> {
  const organization = await database.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!organization) {
    logger.error("upload for an unknown organization", { organizationId });
    return "uploads.storage-failed";
  }
  if (id === undefined) {
    return null;
  }
  const taken = await database.upload.findFirst({
    where: { id, organizationId },
    select: { id: true },
  });
  return taken ? "uploads.exists" : null;
}

export async function saveUpload(
  context: ServerUploadContext,
  input: SaveUploadInput,
  { signal, tx }: SaveUploadOptions = {},
): Promise<SaveUploadResult> {
  const stopped = callerSignal(context, signal);
  if (stopped.aborted) {
    cancelStreamOf(input);
    throw stopped.reason;
  }
  const parsed = saveUploadSchema.safeParse(input);
  if (!parsed.success) {
    cancelStreamOf(input);
    return { ok: false, code: "uploads.invalid-input" };
  }
  const { content, fileName, id, purpose } = parsed.data;
  const finished = new AbortController();
  const upload = {
    id,
    fileName,
    purpose,
    content:
      content instanceof Uint8Array
        ? contentOfBytes(content)
        : contentOfBody(
            content.stream,
            content.size,
            AbortSignal.any([stopped, finished.signal]),
          ),
    signal: stopped,
    beforeRecord: async () => stopped.throwIfAborted(),
  };
  try {
    const { organizationId } = context;
    const code = await refusalBeforeWrite(tx ?? prisma, organizationId, id);
    stopped.throwIfAborted();
    return code ? { ok: false, code } : await storeUpload(context, upload, tx);
  } catch (error) {
    throw error instanceof UploadAbortedError ? stopped.reason : error;
  } finally {
    // WHY: this cancels the rest of a stream whose content was refused.
    finished.abort();
  }
}
