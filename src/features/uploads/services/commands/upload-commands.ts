"use server";

import { z } from "zod";
import { prisma } from "@/shared/lib/prisma";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { can } from "@/shared/lib/auth/permissions";
import { codedError, failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { organizationScope } from "@/features/storage/api";
import { deleteStoredObject, isKeyInScope } from "../stored-object";
import { uploadScope } from "../upload-scope";

const deleteUpload = defineCommand({
  key: "uploads.delete",
  module: "uploads",
  access: "member",
  input: z.object({ id: z.uuid() }),
  failureCode: "uploads.delete-failed",
  events: ["uploads.deleted"],
  run: async ({ id }, context, emit): Promise<OperationResult> => {
    const upload = await prisma.upload.findFirst({
      where: uploadScope.where(context, {
        id,
        organizationId: context.organizationId,
      }),
    });
    if (!upload || upload.visibility === "SERVER") {
      return failure("uploads.not-found");
    }
    const allowed =
      upload.uploadedById === context.userId ||
      can(context, "uploads.delete-others");
    if (!allowed) {
      throw codedError("uploads.delete-denied");
    }
    const scope = organizationScope(context);
    if (!isKeyInScope(scope, upload)) {
      return failure("uploads.delete-failed");
    }
    await prisma.$transaction(async (tx) => {
      await tx.upload.deleteMany({
        where: { id: upload.id, organizationId: context.organizationId },
      });
      await emit("uploads.deleted", { uploadId: upload.id }, { tx });
    });
    // WHY: a rolled-back transaction must not leave a row that points to a deleted object.
    await deleteStoredObject(scope, upload);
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
