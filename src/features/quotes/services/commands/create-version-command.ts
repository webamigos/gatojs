"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { newVersionRefusal } from "../../contracts/new-version";
import { createVersionSchema } from "../../contracts/new-version.schemas";
import { copiedContent } from "../copied-content";
import { findVersion } from "../find-version";
import { insertVersion } from "../insert-version";
import { refusal } from "../quote-client";
import { personOfNewVersion } from "../quote-parties";
import { quoteScope } from "../quote-scope";
import { readSettings } from "../settings";
import { usualLastDay } from "../validity";

const createVersion = defineCommand({
  key: "quotes.create-version",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: createVersionSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.version-created"],
  run: (
    input,
    context,
    emit,
  ): Promise<OperationResult<{ versionNumber: number }>> =>
    prisma.$transaction(async (tx) => {
      const source = await findVersion(tx, context, input.versionId);
      const { quote } = source;
      const code = newVersionRefusal(quote.versions);
      if (code !== null) {
        throw refusal(code);
      }
      const latest = Math.max(
        ...quote.versions.map(({ versionNumber }) => versionNumber),
      );
      if (source.versionNumber !== latest) {
        throw refusal("core.record-changed");
      }
      const { validForDays } = await readSettings(tx, context);
      const content = await copiedContent(
        tx,
        context,
        source,
        usualLastDay(context, validForDays),
      );
      const versionNumber = latest + 1;
      const versionId = await insertVersion(tx, context, {
        quote,
        versionNumber,
        content,
      });
      await tx.quote.updateMany({
        where: quoteScope.where(context, {
          id: quote.id,
          organizationId: context.organizationId,
        }),
        data: { personId: await personOfNewVersion(tx, context, quote) },
      });
      await emit(
        "quotes.version-created",
        { quoteId: quote.id, number: quote.number, versionId, versionNumber },
        { tx },
      );
      return { success: true, data: { versionNumber } };
    }),
});

export async function createVersionCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ versionNumber: number }>> {
  return runCommand(createVersion, input, confirmation);
}
