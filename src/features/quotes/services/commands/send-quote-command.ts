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
    const { changes, url } = await prisma.$transaction(async (tx) => {
      const sent = await sendVersion(tx, context, input);
      const { quote, versionNumber } = sent.found;
      const facts = { quoteId: quote.id, number: quote.number, versionNumber };
      const changed = [
        { change: sent.change, versionNumber },
        ...sent.superseded,
      ];
      for (const { change, versionNumber: changedNumber } of changed) {
        await emit(
          "quotes.status-changed",
          { ...change, ...facts, versionNumber: changedNumber },
          { tx },
        );
      }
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
      return {
        changes: changed.map(({ change }) => change),
        url: sent.link.url,
      };
    });
    for (const change of changes) {
      await auditTransition(quoteWorkflow, context, change);
    }
    return { success: true, data: { url } };
  },
});

export async function sendQuoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ url: string }>> {
  return runCommand(sendQuote, input, confirmation);
}
