"use server";

import { deleteStatusHistory } from "@/features/workflows/api";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteRequestSchema } from "../../contracts/request.schemas";
import { requestWorkflow } from "../../request-workflow";

const deleteRequest = defineCommand({
  key: "requests.delete",
  module: "requests",
  access: "module",
  permission: "requests.delete",
  input: deleteRequestSchema,
  failureCode: "requests.delete-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.deleted"],
  run: async ({ id }, context, emit): Promise<OperationResult<void>> => {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.request.deleteMany({
        where: {
          id,
          organizationId: context.organizationId,
          archivedAt: anyArchiveState,
        },
      });
      if (count === 0) {
        throw codedError("workflows.record-not-found");
      }
      await deleteStatusHistory(tx, requestWorkflow, context, id);
      await emit("requests.deleted", { requestId: id }, { tx });
    });
    return { success: true };
  },
});

export async function deleteRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteRequest, input, confirmation);
}
