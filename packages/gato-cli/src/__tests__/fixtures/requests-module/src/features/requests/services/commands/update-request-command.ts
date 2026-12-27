"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateRequestSchema } from "../../contracts/request.schemas";

const updateRequest = defineCommand({
  key: "requests.update",
  module: "requests",
  access: "module",
  input: updateRequestSchema,
  failureCode: "requests.update-failed",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.updated"],
  run: (
    { id, title, version },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.request.updateMany({
        where: { id, organizationId, ...unchangedSince(version) },
        data: { title },
      });
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.request.count({ where: { id, organizationId } }),
        );
      }
      await emit("requests.updated", { requestId: id }, { tx });
      return { success: true };
    }),
});

export async function updateRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateRequest, input, confirmation);
}
