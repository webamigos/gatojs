import { randomUUID } from "node:crypto";
import {
  organizationScope,
  putObject,
  StorageLengthError,
  storageKey,
  type StorageScope,
} from "@/features/storage/api";
import { trackAudit } from "@/shared/lib/audit";
import { emitEvent } from "@/shared/lib/events";
import { newId } from "@/shared/lib/ids";
import { logger } from "@/shared/lib/logger";
import type { ModuleUploadPurpose } from "@/shared/lib/modules/define-module";
import { prisma } from "@/shared/lib/prisma";
import type {
  SaveUploadErrorCode,
  SaveUploadResult,
  ServerUploadContext,
  UploadTransaction,
} from "../contracts/server-upload.types";
import {
  InvalidImageError,
  prepareUploadBody,
  ResizeUnavailableError,
} from "./prepare-upload-body";
import { deleteStoredObject } from "./stored-object";
import { IncompleteBodyError, type UploadContent } from "./upload-content";
import { resolveUploadOrigin, type UploadOrigin } from "./upload-origin";
import { resolveUploadPurpose } from "./upload-purposes";
import { uploadResponse } from "./upload-response";
import { inUploadTransaction, isDryRun, once } from "./upload-transaction";
import {
  refusedUploadSize,
  type UploadRefusal,
  type UploadValidation,
  validateUpload,
} from "./validate-upload";

const SAVED_VISIBILITY = {
  public: "PUBLIC",
  organization: "ORGANIZATION",
  server: "SERVER",
} as const;

const REFUSAL_CODES: Record<UploadRefusal["error"], SaveUploadErrorCode> = {
  empty: "uploads.empty",
  too_large: "uploads.too-large",
  unsupported_type: "uploads.unsupported-type",
};

type AcceptedType = Extract<UploadValidation, { ok: true }>;
type Refused = Extract<SaveUploadResult, { ok: false }>;
type Recorded = Extract<SaveUploadResult, { ok: true }>;

interface IncomingUpload {
  id?: string;
  fileName: string;
  purpose: string;
  content: UploadContent;
}

export interface RequestedUpload extends IncomingUpload {
  signal?: AbortSignal;
  beforeRecord?: () => Promise<void>;
}

interface PreparedObject {
  size: number;
  mimeType: string;
  extension: string;
  write(scope: StorageScope, key: string): Promise<void>;
  confirmSize(): Promise<void>;
}

interface PreparedUpload {
  id: string;
  organizationId: string;
  key: string;
  purpose: ModuleUploadPurpose;
  fileName: string;
  object: PreparedObject;
}

export class UploadAbortedError extends Error {
  name = "UploadAbortedError";

  constructor(options?: ErrorOptions) {
    super("The sender stopped the upload", options);
  }
}

function refused(code: SaveUploadErrorCode): Refused {
  return { ok: false, code };
}

function codeOfContentError(error: unknown): SaveUploadErrorCode | null {
  if (
    error instanceof IncompleteBodyError ||
    error instanceof StorageLengthError
  ) {
    return "uploads.incomplete";
  }
  if (error instanceof InvalidImageError) {
    return "uploads.invalid-image";
  }
  if (error instanceof ResizeUnavailableError) {
    return "uploads.resize-unavailable";
  }
  return null;
}

async function prepareObject(
  content: UploadContent,
  purpose: ModuleUploadPurpose,
  type: AcceptedType,
): Promise<PreparedObject> {
  if (!purpose.resizeImage) {
    return {
      size: content.size,
      mimeType: type.mimeType,
      extension: type.extension,
      write: (scope, key) => content.write(scope, key, type.mimeType),
      confirmSize: () => content.confirmSize(),
    };
  }
  const { bytes, mimeType, extension } = await prepareUploadBody(
    await content.readAll(),
    purpose,
    { mimeType: type.mimeType, extension: type.extension },
  );
  return {
    size: bytes.length,
    mimeType,
    extension,
    write: (scope, key) => putObject(scope, key, bytes, mimeType),
    confirmSize: async () => undefined,
  };
}

async function checkContent(
  { content, fileName }: IncomingUpload,
  purpose: ModuleUploadPurpose,
): Promise<PreparedObject | Refused> {
  const type = await validateUpload(
    await content.readStart(),
    purpose,
    fileName,
  );
  return type.ok
    ? prepareObject(content, purpose, type)
    : refused(REFUSAL_CODES[type.error]);
}

// WHY: an id from the caller can come back after a deletion or a rollback, and then the key of the
// older file must not be the key of the new one.
function objectOf({ id: ownId }: IncomingUpload): { id: string; name: string } {
  const id = ownId ?? newId();
  return { id, name: ownId === undefined ? id : `${id}-${randomUUID()}` };
}

async function prepareUpload(
  { organizationId }: ServerUploadContext,
  incoming: IncomingUpload,
  signal?: AbortSignal,
): Promise<PreparedUpload | Refused> {
  const purpose = resolveUploadPurpose(incoming.purpose);
  if (!purpose) {
    return refused("uploads.unknown-purpose");
  }
  const refusedSize = refusedUploadSize(incoming.content.size, purpose);
  if (refusedSize) {
    return refused(REFUSAL_CODES[refusedSize.error]);
  }
  let object: PreparedObject | Refused;
  try {
    object = await checkContent(incoming, purpose);
  } catch (error) {
    if (signal?.aborted) {
      throw new UploadAbortedError({ cause: error });
    }
    const code = codeOfContentError(error);
    if (code === null) {
      throw error;
    }
    if (code === "uploads.resize-unavailable") {
      logger.error("upload image cannot be resized", {
        organizationId,
        purpose: purpose.key,
        err: error,
      });
    }
    return refused(code);
  }
  if ("ok" in object) {
    return object;
  }
  const scope = organizationScope({ organizationId });
  const { id, name } = objectOf(incoming);
  const key = storageKey(scope, purpose.key, `${name}.${object.extension}`);
  const { fileName } = incoming;
  return { id, organizationId, key, purpose, fileName, object };
}

async function removeWrittenObject(upload: PreparedUpload): Promise<void> {
  if (!isDryRun()) {
    await deleteStoredObject(
      organizationScope(upload),
      upload,
      "upload rollback failed",
    );
  }
}

async function writeObject(
  upload: PreparedUpload,
  signal?: AbortSignal,
): Promise<Refused | null> {
  const { id, key, object, organizationId } = upload;
  try {
    if (isDryRun()) {
      await object.confirmSize();
    } else {
      await object.write(organizationScope({ organizationId }), key);
    }
    return null;
  } catch (error) {
    const aborted = signal?.aborted === true;
    const code = codeOfContentError(error);
    if (!aborted && code === null) {
      logger.error("upload putObject failed", {
        organizationId,
        uploadId: id,
        err: error,
      });
    }
    await removeWrittenObject(upload);
    if (aborted) {
      throw new UploadAbortedError({ cause: error });
    }
    return refused(code ?? "uploads.storage-failed");
  }
}

function rowOf(upload: PreparedUpload, { authorId }: UploadOrigin) {
  const { fileName, id, key, object, organizationId, purpose } = upload;
  return {
    id,
    organizationId,
    uploadedById: authorId,
    purpose: purpose.key,
    key,
    fileName,
    mimeType: object.mimeType,
    size: object.size,
    visibility: SAVED_VISIBILITY[purpose.visibility],
  };
}

async function announceIn(
  tx: UploadTransaction,
  { fileName, id, key, object, purpose }: PreparedUpload,
  origin: UploadOrigin,
): Promise<Recorded> {
  const { mimeType, size } = object;
  const announcement = await emitEvent(
    origin.event,
    "uploads.created",
    { uploadId: id, purpose: purpose.key, mimeType, size },
    { tx },
  );
  return {
    ok: true,
    upload: uploadResponse({ id, fileName, mimeType, size }),
    afterCommit: once(async () => {
      await trackAudit({
        ...origin.audit,
        action: "upload.created",
        entityType: "upload",
        entityId: id,
        newData: { purpose: purpose.key, key, size },
      });
      await announcement.afterCommit();
    }),
  };
}

async function recordIn(
  tx: UploadTransaction,
  context: ServerUploadContext,
  upload: PreparedUpload,
  hasOwnId: boolean,
): Promise<SaveUploadResult> {
  const origin = await resolveUploadOrigin(tx, context);
  const data = rowOf(upload, origin);
  if (!hasOwnId) {
    await tx.upload.create({ data });
    return announceIn(tx, upload, origin);
  }
  // WHY: a unique error would break the transaction of the caller.
  const { count } = await tx.upload.createMany({ data, skipDuplicates: true });
  return count === 0
    ? refused("uploads.exists")
    : announceIn(tx, upload, origin);
}

async function isRecorded({
  id,
  key,
  organizationId,
}: PreparedUpload): Promise<boolean> {
  const row = await prisma.upload.findFirst({
    where: { id, key, organizationId },
    select: { id: true },
  });
  return row !== null;
}

// WHY: the connection can break after Postgres has committed and before it answers. Then the row
// exists, and it must keep its file.
async function resultOfUnclearCommit(
  upload: PreparedUpload,
  built: Recorded,
): Promise<SaveUploadResult> {
  try {
    if (await isRecorded(upload)) {
      return built;
    }
  } catch (error) {
    logger.error("upload row could not be checked, so its file stays", {
      organizationId: upload.organizationId,
      uploadId: upload.id,
      err: error,
    });
    return refused("uploads.storage-failed");
  }
  await removeWrittenObject(upload);
  return refused("uploads.storage-failed");
}

async function recordUpload(
  context: ServerUploadContext,
  upload: PreparedUpload,
  hasOwnId: boolean,
  callerTx: UploadTransaction | undefined,
): Promise<SaveUploadResult> {
  let built: SaveUploadResult | undefined;
  let result: SaveUploadResult;
  try {
    result = await inUploadTransaction(callerTx, async (tx) => {
      built = await recordIn(tx, context, upload, hasOwnId);
      return built;
    });
  } catch (error) {
    logger.error("upload record create failed", {
      organizationId: upload.organizationId,
      uploadId: upload.id,
      err: error,
    });
    // WHY: an error result would let the caller commit a row that nobody was told about.
    if (callerTx !== undefined) {
      throw error;
    }
    if (built?.ok) {
      return resultOfUnclearCommit(upload, built);
    }
    result = refused("uploads.storage-failed");
  }
  if (!result.ok) {
    await removeWrittenObject(upload);
  }
  return result;
}

export async function storeUpload(
  context: ServerUploadContext,
  { signal, beforeRecord, ...incoming }: RequestedUpload,
  callerTx?: UploadTransaction,
): Promise<SaveUploadResult> {
  const upload = await prepareUpload(context, incoming, signal);
  if ("ok" in upload) {
    return upload;
  }
  const failedWrite = await writeObject(upload, signal);
  if (failedWrite) {
    return failedWrite;
  }
  try {
    await beforeRecord?.();
  } catch (error) {
    await removeWrittenObject(upload);
    throw error;
  }
  const result = await recordUpload(
    context,
    upload,
    incoming.id !== undefined,
    callerTx,
  );
  if (result.ok && callerTx === undefined) {
    await result.afterCommit();
  }
  return result;
}
