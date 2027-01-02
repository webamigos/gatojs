"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { quoteLinksSchema } from "../../contracts/send.schemas";
import { QUOTE_TARGET } from "../../contracts/shared-quote";
import { findVersion } from "../find-version";
import { refusal } from "../quote-client";
import { createQuoteLink } from "../quote-link";

const createLink = defineCommand({
  key: "quotes.create-link",
  module: "quotes",
  access: "module",
  permission: "quotes.send",
  input: quoteLinksSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["share-links.created"],
  run: (
    { versionId },
    context,
    emit,
  ): Promise<OperationResult<{ url: string }>> =>
    prisma.$transaction(async (tx) => {
      const found = await findVersion(tx, context, versionId);
      if (found.status !== "sent") {
        throw refusal("quotes.not-sent");
      }
      const { id, url } = await createQuoteLink(tx, context, found);
      await emit(
        "share-links.created",
        { shareLinkId: id, target: QUOTE_TARGET, targetId: versionId },
        { tx },
      );
      return { success: true, data: { url } };
    }),
});

export async function createLinkCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ url: string }>> {
  return runCommand(createLink, input, confirmation);
}
