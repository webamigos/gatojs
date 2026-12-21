"use server";

import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { logger } from "@/shared/lib/logger";
import { can } from "@/shared/lib/auth/permissions";
import { codedError, failure } from "@/shared/lib/commands/command-errors";
import {
  defineCommand,
  type CommandContext,
} from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import {
  assertKeyInScope,
  deleteObject,
  InvalidStorageKeyError,
  organizationScope,
  StorageScopeError,
  type StorageScope,
} from "@/features/storage/api";

interface StoredUpload {
  id: string;
  key: string;
}

function isKeyInScope(
  scope: StorageScope,
  upload: StoredUpload,
  context: CommandContext,
): boolean {
  try {
    assertKeyInScope(scope, upload.key);
    return true;
  } catch (error) {
    if (
      error instanceof InvalidStorageKeyError ||
      error instanceof StorageScopeError
    ) {
      logger.error("upload key rejected by storage scope", {
        organizationId: context.organizationId,
        err: error,
        uploadId: upload.id,
      });
      return false;
    }
    throw error;
  }
}

async function deleteStoredObject(
  scope: StorageScope,
  upload: StoredUpload,
  context: CommandContext,
): Promise<void> {
  try {
    await deleteObject(scope, upload.key);
  } catch (error) {
    logger.error("upload deleteObject failed", {
      organizationId: context.organizationId,
      uploadId: upload.id,
      err: error,
      key: upload.key,
    });
  }
}

const deleteUpload = defineCommand({
  key: "uploads.delete",
  module: "uploads",
  access: "member",
  input: z.object({ id: z.uuid() }),
  failureCode: "uploads.delete-failed",
  events: ["uploads.deleted"],
  run: async ({ id }, context, emit): Promise<OperationResult> => {
    const upload = await prisma.upload.findFirst({
      where: { id, organizationId: context.organizationId },
    });
    if (!upload) {
      return failure("uploads.delete-failed");
    }
    const allowed =
      upload.uploadedById === context.userId ||
      can(context, "uploads.delete-others");
    if (!allowed) {
      throw codedError("uploads.delete-denied");
    }
    const scope = organizationScope(context);
    if (!isKeyInScope(scope, upload, context)) {
      return failure("uploads.delete-failed");
    }
    await prisma.$transaction(async (tx) => {
      await tx.upload.deleteMany({
        where: { id: upload.id, organizationId: context.organizationId },
      });
      await emit("uploads.deleted", { uploadId: upload.id }, { tx });
    });
    // WHY: a rolled-back transaction must not leave a row that points to a deleted object.
    await deleteStoredObject(scope, upload, context);
    await trackAudit({
      ...auditActor(context),
      action: "upload.deleted",
      entityType: "upload",
      entityId: upload.id,
      oldData: { purpose: upload.purpose, key: upload.key, size: upload.size },
    });
    return { success: true };
  },
});

export async function deleteUploadCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(deleteUpload, input, confirmation);
}
