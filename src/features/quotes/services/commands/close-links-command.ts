"use server";

import { revokeShareLinks } from "@/features/share-links/api";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { quoteLinksSchema } from "../../contracts/send.schemas";
import { QUOTE_TARGET } from "../../contracts/shared-quote";
import { findVersion } from "../find-version";

const closeLinks = defineCommand({
  key: "quotes.close-links",
  module: "quotes",
  access: "module",
  permission: "quotes.send",
  input: quoteLinksSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["share-links.revoked"],
  run: (
    { versionId },
    context,
    emit,
  ): Promise<OperationResult<{ closed: number }>> =>
    prisma.$transaction(async (tx) => {
      await findVersion(tx, context, versionId);
      const record = { target: QUOTE_TARGET, targetId: versionId };
      const { ids } = await revokeShareLinks(tx, context, record);
      for (const shareLinkId of ids) {
        await emit("share-links.revoked", { shareLinkId, ...record }, { tx });
      }
      return { success: true, data: { closed: ids.length } };
    }),
});

export async function closeLinksCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ closed: number }>> {
  return runCommand(closeLinks, input, confirmation);
}
