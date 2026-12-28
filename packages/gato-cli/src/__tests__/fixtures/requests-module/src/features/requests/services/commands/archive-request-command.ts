"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { requestArchive } from "../../request-archive";

const archiveRequest = defineCommand({
  key: "requests.archive",
  module: "requests",
  access: "module",
  permission: "requests.archive",
  input: archiveInputSchema,
  failureCode: "requests.archive-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.archived"],
  run: (input, context, emit) =>
    runArchive(
      requestArchive,
      context,
      input,
      async (tx, { recordId, archivedAt }) => {
        await tx.requestItem.updateMany({
          where: {
            organizationId: context.organizationId,
            requestId: recordId,
          },
          data: { archivedAt, archivedById: context.userId },
        });
        await emit("requests.archived", { recordId }, { tx });
      },
    ),
});

export async function archiveRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveRequest, input, confirmation);
}
