import { newId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { emitEvent, eventOrigin } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import {
  failure as codedFailure,
  resolveCommandResult,
} from "@/shared/lib/commands/command-errors";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  assertServiceModeConfirmed,
  ServiceModeConfirmationError,
} from "@/shared/lib/auth/service-mode";
import { uploadFormSchema } from "../../contracts/upload.schemas";
import type { CreateUploadResult } from "../../contracts/upload.types";
import { readOrgContextForApi } from "../api-org-context";
import { InvalidImageError, prepareUploadBody } from "../prepare-upload-body";
import {
  deleteObject,
  organizationScope,
  putObject,
  storageKey,
} from "@/features/storage/api";
import { resolveUploadPurpose } from "../upload-purposes";
import { validateUpload } from "../validate-upload";

function readConfirmation(formData: FormData): unknown {
  const raw = formData.get("serviceModeConfirmation");
  if (typeof raw !== "string") {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function failure(
  status: 400 | 401 | 403 | 404 | 413 | 415 | 500,
  error: string,
): CreateUploadResult {
  return { status, body: { error } };
}

export async function createUpload(
  formData: FormData,
): Promise<CreateUploadResult> {
  if (!isModuleEnabled("uploads")) {
    return failure(404, "not_found");
  }
  const contextResult = await readOrgContextForApi();
  if (!contextResult.ok) {
    return failure(contextResult.status, "unauthorized");
  }
  const { context } = contextResult;
  try {
    assertServiceModeConfirmed(context, readConfirmation(formData));
  } catch (error) {
    if (error instanceof ServiceModeConfirmationError) {
      const resolved = await resolveCommandResult(
        codedFailure(error.code ?? error.message),
      );
      return failure(403, resolved.error ?? error.message);
    }
    throw error;
  }
  return runInRequestOrganization(context, () =>
    storeUpload(context, formData),
  );
}

async function storeUpload(
  context: OrgContext,
  formData: FormData,
): Promise<CreateUploadResult> {
  const parsed = uploadFormSchema.safeParse({
    file: formData.get("file"),
    purpose: formData.get("purpose"),
  });
  if (!parsed.success) {
    return failure(400, "invalid_input");
  }
  const purpose = resolveUploadPurpose(parsed.data.purpose);
  if (!purpose) {
    return failure(400, "unknown_purpose");
  }

  const original = new Uint8Array(await parsed.data.file.arrayBuffer());
  const validation = await validateUpload(original, purpose);
  if (!validation.ok) {
    return failure(validation.status, validation.error);
  }

  let prepared: Awaited<ReturnType<typeof prepareUploadBody>>;
  try {
    prepared = await prepareUploadBody(original, purpose, validation);
  } catch (error) {
    if (error instanceof InvalidImageError) {
      return failure(400, "invalid_image");
    }
    throw error;
  }

  const id = newId();
  const scope = organizationScope(context);
  const key = storageKey(scope, purpose.key, `${id}.${prepared.extension}`);
  try {
    await putObject(scope, key, prepared.bytes, prepared.mimeType);
  } catch (error) {
    logger.error("upload putObject failed", {
      organizationId: context.organizationId,
      uploadId: id,
      err: error,
    });
    return failure(500, "storage_failed");
  }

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
          fileName: parsed.data.file.name,
          mimeType: prepared.mimeType,
          size: prepared.bytes.length,
          visibility:
            purpose.visibility === "public" ? "PUBLIC" : "ORGANIZATION",
        },
      });
      return emitEvent(
        eventOrigin(context),
        "uploads.created",
        {
          uploadId: id,
          purpose: purpose.key,
          mimeType: prepared.mimeType,
          size: prepared.bytes.length,
        },
        { tx },
      );
    });
  } catch (error) {
    logger.error("upload record create failed", {
      organizationId: context.organizationId,
      uploadId: id,
      err: error,
    });
    await deleteObject(scope, key).catch((cleanupError: unknown) => {
      logger.error("upload rollback failed", {
        organizationId: context.organizationId,
        uploadId: id,
        key,
        err: cleanupError,
      });
    });
    return failure(500, "storage_failed");
  }

  await trackAudit({
    ...auditActor(context),
    action: "upload.created",
    entityType: "upload",
    entityId: id,
    newData: { purpose: purpose.key, key, size: prepared.bytes.length },
  });
  await announcement.afterCommit();

  return {
    status: 201,
    body: {
      id,
      url: `/api/uploads/${id}`,
      fileName: parsed.data.file.name,
      mimeType: prepared.mimeType,
      size: prepared.bytes.length,
    },
  };
}
