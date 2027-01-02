"use server";

import { auditTransition } from "@/features/workflows/api";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { sendQuoteSchema } from "../../contracts/send.schemas";
import { QUOTE_TARGET } from "../../contracts/shared-quote";
import { quoteWorkflow } from "../../quote-workflow";
import { sendVersion } from "../send-version";

const sendQuote = defineCommand({
  key: "quotes.send",
  module: "quotes",
  access: "module",
  permission: "quotes.send",
  input: sendQuoteSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.status-changed", "quotes.sent", "share-links.created"],
  run: async (
    input,
    context,
    emit,
  ): Promise<OperationResult<{ url: string }>> => {
    const { versionId } = input;
    const { change, url } = await prisma.$transaction(async (tx) => {
      const sent = await sendVersion(tx, context, input);
      const { quote, versionNumber } = sent.found;
      const facts = { quoteId: quote.id, number: quote.number, versionNumber };
      await emit("quotes.status-changed", { ...sent.change, ...facts }, { tx });
      await emit("quotes.sent", { ...facts, versionId }, { tx });
      await emit(
        "share-links.created",
        {
          shareLinkId: sent.link.id,
          target: QUOTE_TARGET,
          targetId: versionId,
        },
        { tx },
      );
      return { change: sent.change, url: sent.link.url };
    });
    await auditTransition(quoteWorkflow, context, change);
    return { success: true, data: { url } };
  },
});

export async function sendQuoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ url: string }>> {
  return runCommand(sendQuote, input, confirmation);
}
