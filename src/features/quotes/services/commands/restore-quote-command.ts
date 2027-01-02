"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { quoteArchive } from "../../archives";
import { quoteScope } from "../quote-scope";

const restoreQuote = defineCommand({
  key: "quotes.restore-quote",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: archiveInputSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.restored"],
  run: async (input, context, emit) => {
    await quoteScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runRestore(
      quoteArchive,
      context,
      input,
      async (tx, { recordId }) => {
        await emit("quotes.restored", { recordId }, { tx });
      },
    );
  },
});

export async function restoreQuoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreQuote, input, confirmation);
}
