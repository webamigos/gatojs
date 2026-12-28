"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { withinMillisecond } from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { requestArchive } from "../../request-archive";

const restoreRequest = defineCommand({
  key: "requests.restore",
  module: "requests",
  access: "module",
  permission: "requests.archive",
  input: archiveInputSchema,
  failureCode: "requests.restore-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.restored"],
  run: (input, context, emit) =>
    runRestore(
      requestArchive,
      context,
      input,
      async (tx, { recordId, archivedAt }) => {
        await tx.requestItem.updateMany({
          where: {
            organizationId: context.organizationId,
            requestId: recordId,
            archivedAt: withinMillisecond(archivedAt),
          },
          data: { archivedAt: null, archivedById: null },
        });
        await emit("requests.restored", { recordId }, { tx });
      },
    ),
});

export async function restoreRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreRequest, input, confirmation);
}
