"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { quoteArchive } from "../../archives";
import { assertNothingOpen } from "../open-versions";
import { quoteScope } from "../quote-scope";

const archiveQuote = defineCommand({
  key: "quotes.archive-quote",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: archiveInputSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.archived"],
  run: async (input, context, emit) => {
    await quoteScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runArchive(
      quoteArchive,
      context,
      input,
      async (tx, { recordId }) => {
        await assertNothingOpen(tx, context, recordId);
        await emit("quotes.archived", { recordId }, { tx });
      },
    );
  },
});

export async function archiveQuoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveQuote, input, confirmation);
}
