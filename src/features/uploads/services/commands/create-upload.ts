import { newId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { emitEvent, eventOrigin } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import {
  failure as codedFailure,
  resolveCommandResult,
} from "@/shared/lib/commands/command-errors";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { forgetRequestAuth } from "@/shared/lib/auth/request-auth";
import {
  assertServiceModeConfirmed,
  ServiceModeConfirmationError,
} from "@/shared/lib/auth/service-mode";
import type { ModuleUploadPurpose } from "@/shared/lib/modules/define-module";
import {
  rawUploadSchema,
  uploadFormSchema,
} from "../../contracts/upload.schemas";
import type { CreateUploadResult } from "../../contracts/upload.types";
import { readOrgContextForApi } from "../api-org-context";
import { InvalidImageError, prepareUploadBody } from "../prepare-upload-body";
import {
  deleteObject,
  organizationScope,
  putObject,
  StorageLengthError,
  storageKey,
  type StorageScope,
} from "@/features/storage/api";
import { resolveUploadPurpose } from "../upload-purposes";
import {
  contentOfBody,
  contentOfFile,
  IncompleteBodyError,
  type UploadContent,
} from "../upload-content";
import {
  refusedUploadSize,
  type UploadValidation,
  validateUpload,
} from "../validate-upload";

const WHOLE_NUMBER = /^\d+$/;

type UploadFailure = Exclude<CreateUploadResult, { status: 201 }>;
type RefusedStatus = Exclude<UploadFailure["status"], 499>;
type AcceptedType = Extract<UploadValidation, { ok: true }>;

interface IncomingUpload {
  fileName: string;
  purpose: string;
  content: UploadContent;
  signal?: AbortSignal;
  recheckAccess?: () => Promise<UploadFailure | null>;
}

interface PreparedObject {
  size: number;
  mimeType: string;
  extension: string;
  write(scope: StorageScope, key: string): Promise<void>;
}

interface StoredUpload {
  id: string;
  key: string;
  purpose: ModuleUploadPurpose;
  fileName: string;
  mimeType: string;
  size: number;
}

function readConfirmation(raw: unknown): unknown {
  if (typeof raw !== "string") {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function failure(status: RefusedStatus, error: string): UploadFailure {
  return { status, body: { error } };
}

function refusalFor(
  error: unknown,
  signal: AbortSignal | undefined,
): UploadFailure | null {
  if (signal?.aborted) {
    return { status: 499, body: null };
  }
  if (
    error instanceof IncompleteBodyError ||
    error instanceof StorageLengthError
  ) {
    return failure(400, "invalid_input");
  }
  if (error instanceof InvalidImageError) {
    return failure(400, "invalid_image");
  }
  return null;
}

async function authorizeUpload(
  confirmation: unknown,
): Promise<
  { ok: true; context: OrgContext } | { ok: false; refusal: UploadFailure }
> {
  if (!isModuleEnabled("uploads")) {
    return { ok: false, refusal: failure(404, "not_found") };
  }
  const access = await readOrgContextForApi();
  if (!access.ok) {
    return { ok: false, refusal: failure(access.status, "unauthorized") };
  }
  try {
    assertServiceModeConfirmed(access.context, readConfirmation(confirmation));
  } catch (error) {
    if (error instanceof ServiceModeConfirmationError) {
      const resolved = await resolveCommandResult(
        codedFailure(error.code ?? error.message),
      );
      return {
        ok: false,
        refusal: failure(403, resolved.error ?? error.message),
      };
    }
    throw error;
  }
  return access;
}

function isSameAccess(before: OrgContext, now: OrgContext): boolean {
  return (
    before.userId === now.userId &&
    before.organizationId === now.organizationId &&
    before.serviceMode === now.serviceMode
  );
}

async function refusalOfChangedAccess(
  before: OrgContext,
  confirmation: unknown,
): Promise<UploadFailure | null> {
  forgetRequestAuth();
  const access = await withoutTenantScope(
    "uploads: another organization may be active after the body has arrived",
    () => authorizeUpload(confirmation),
  );
  if (!access.ok) {
    return access.refusal;
  }
  return isSameAccess(before, access.context)
    ? null
    : failure(403, "unauthorized");
}

export async function createUpload(
  formData: FormData,
): Promise<CreateUploadResult> {
  const access = await authorizeUpload(formData.get("serviceModeConfirmation"));
  if (!access.ok) {
    return access.refusal;
  }
  return runInRequestOrganization(access.context, async () => {
    const parsed = uploadFormSchema.safeParse({
      file: formData.get("file"),
      purpose: formData.get("purpose"),
    });
    if (!parsed.success) {
      return failure(400, "invalid_input");
    }
    const { file, purpose } = parsed.data;
    return storeUpload(access.context, {
      fileName: file.name,
      purpose,
      content: contentOfFile(file),
    });
  });
}

export async function createRawUpload(
  request: Request,
): Promise<CreateUploadResult> {
  const content = contentOfBody(
    request.body ?? new Blob().stream(),
    Number(request.headers.get("content-length")),
    request.signal,
  );
  try {
    return await receiveRawUpload(request, content);
  } finally {
    void content.dropRest();
  }
}

async function receiveRawUpload(
  { headers, signal, url }: Request,
  content: UploadContent,
): Promise<CreateUploadResult> {
  if (!WHOLE_NUMBER.test(headers.get("content-length") ?? "")) {
    return failure(411, "length_required");
  }
  const confirmation = headers.get("x-service-mode-confirmation");
  const access = await authorizeUpload(confirmation);
  if (!access.ok) {
    return access.refusal;
  }
  return runInRequestOrganization(access.context, async () => {
    const parsed = rawUploadSchema.safeParse({
      contentType: headers.get("content-type"),
      fileName: headers.get("x-file-name"),
      purpose: new URL(url).searchParams.get("purpose"),
    });
    if (!parsed.success) {
      return failure(400, "invalid_input");
    }
    return storeUpload(access.context, {
      fileName: parsed.data.fileName,
      purpose: parsed.data.purpose,
      content,
      signal,
      recheckAccess: () => refusalOfChangedAccess(access.context, confirmation),
    });
  });
}

async function storeUpload(
  context: OrgContext,
  {
    content,
    fileName,
    purpose: purposeKey,
    signal,
    recheckAccess = async () => null,
  }: IncomingUpload,
): Promise<CreateUploadResult> {
  const purpose = resolveUploadPurpose(purposeKey);
  if (!purpose) {
    return failure(400, "unknown_purpose");
  }
  const refusedSize = refusedUploadSize(content.size, purpose);
  if (refusedSize) {
    return failure(refusedSize.status, refusedSize.error);
  }

  let prepared: PreparedObject;
  try {
    const type = await validateUpload(
      await content.readStart(),
      purpose,
      fileName,
    );
    if (!type.ok) {
      return failure(type.status, type.error);
    }
    prepared = await prepareObject(content, purpose, type);
  } catch (error) {
    const refusal = refusalFor(error, signal);
    if (refusal) {
      return refusal;
    }
    throw error;
  }

  const id = newId();
  const scope = organizationScope(context);
  const key = storageKey(scope, purpose.key, `${id}.${prepared.extension}`);
  try {
    await prepared.write(scope, key);
  } catch (error) {
    const refusal = refusalFor(error, signal);
    if (!refusal) {
      logger.error("upload putObject failed", {
        organizationId: context.organizationId,
        uploadId: id,
        err: error,
      });
    }
    await removeObject(context, id, key);
    return refusal ?? failure(500, "storage_failed");
  }
  let refusedAccess: UploadFailure | null;
  try {
    refusedAccess = await recheckAccess();
  } catch (error) {
    await removeObject(context, id, key);
    throw error;
  }
  if (refusedAccess) {
    await removeObject(context, id, key);
    return refusedAccess;
  }
  return recordUpload(context, {
    id,
    key,
    purpose,
    fileName,
    mimeType: prepared.mimeType,
    size: prepared.size,
  });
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
  };
}

async function removeObject(
  context: OrgContext,
  uploadId: string,
  key: string,
): Promise<void> {
  try {
    await deleteObject(organizationScope(context), key);
  } catch (error) {
    logger.error("upload rollback failed", {
      organizationId: context.organizationId,
      uploadId,
      key,
      err: error,
    });
  }
}

async function recordUpload(
  context: OrgContext,
  { id, key, purpose, fileName, mimeType, size }: StoredUpload,
): Promise<CreateUploadResult> {
  let announcement: Awaited<ReturnType<typeof emitEvent>>;
  try {
    announcement = await prisma.$transaction(async (tx) => {
      await tx.upload.create({
        data: {
          id,
          organizationId: context.organizationId,
          uploadedById: context.userId,
          purpose: purpose.key,
          key,
          fileName,
          mimeType,
          size,
          visibility:
            purpose.visibility === "public" ? "PUBLIC" : "ORGANIZATION",
        },
      });
      return emitEvent(
        eventOrigin(context),
        "uploads.created",
        { uploadId: id, purpose: purpose.key, mimeType, size },
        { tx },
      );
    });
  } catch (error) {
    logger.error("upload record create failed", {
      organizationId: context.organizationId,
      uploadId: id,
      err: error,
    });
    await removeObject(context, id, key);
    return failure(500, "storage_failed");
  }

  await trackAudit({
    ...auditActor(context),
    action: "upload.created",
    entityType: "upload",
    entityId: id,
    newData: { purpose: purpose.key, key, size },
  });
  await announcement.afterCommit();

  return {
    status: 201,
    body: { id, url: `/api/uploads/${id}`, fileName, mimeType, size },
  };
}
