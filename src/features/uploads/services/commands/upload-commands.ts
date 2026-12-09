"use server";

import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { logger } from "@/shared/lib/logger";
import { can } from "@/shared/lib/auth/permissions";
import { codedError, failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import {
  deleteObject,
  InvalidStorageKeyError,
  organizationScope,
  StorageScopeError,
} from "@/features/storage/api";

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
    try {
      await deleteObject(organizationScope(context), upload.key);
    } catch (error) {
      if (
        error instanceof InvalidStorageKeyError ||
        error instanceof StorageScopeError
      ) {
        logger.error("upload key rejected by storage scope", {
          err: error,
          uploadId: upload.id,
        });
        return failure("uploads.delete-failed");
      }
      logger.error("upload deleteObject failed", {
        err: error,
        key: upload.key,
      });
    }
    await prisma.upload.deleteMany({
      where: { id: upload.id, organizationId: context.organizationId },
    });
    await trackAudit({
      ...auditActor(context),
      action: "upload.deleted",
      entityType: "upload",
      entityId: upload.id,
      oldData: { purpose: upload.purpose, key: upload.key, size: upload.size },
    });
    emit("uploads.deleted", { uploadId: upload.id });
    return { success: true };
  },
});

export async function deleteUploadCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(deleteUpload, input, confirmation);
}
