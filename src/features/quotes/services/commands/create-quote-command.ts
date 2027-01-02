"use server";

import { nextNumber, withUniqueNumber } from "@/features/numbering/api";
import { startWorkflow } from "@/features/workflows/api";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createQuoteSchema } from "../../contracts/quote.schemas";
import { quoteNumbering } from "../../numberings";
import { quoteWorkflow } from "../../quote-workflow";
import { draftContent } from "../draft-content";
import { assertNewParties } from "../quote-parties";
import { quoteScope } from "../quote-scope";
import { assertValidUntil } from "../validity";

const FIRST_VERSION = 1;

const createQuote = defineCommand({
  key: "quotes.create-quote",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: createQuoteSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.created"],
  run: (values, context, emit): Promise<OperationResult<{ id: string }>> => {
    assertValidUntil(context, values.validUntil);
    return withUniqueNumber(quoteNumbering, () =>
      prisma.$transaction(async (tx) => {
        const { organizationId, userId } = context;
        const { companyId, personId, ownerId, currency } = values;
        await assertNewParties(tx, context, values);
        const content = await draftContent(tx, context, values, {
          mayCompanyBeArchived: false,
        });
        const { number } = await nextNumber(tx, context, quoteNumbering);
        const quote = await tx.quote.create({
          data: {
            organizationId,
            number,
            companyId,
            personId,
            ownerId,
            currency,
          },
          select: { id: true },
        });
        const version = await tx.quoteVersion.create({
          data: {
            ...content.version,
            organizationId,
            quoteId: quote.id,
            quoteNumber: number,
            versionNumber: FIRST_VERSION,
            createdById: userId,
          },
          select: { id: true },
        });
        await tx.quoteItem.createMany({
          data: content.items.map((item) => ({
            ...item,
            versionId: version.id,
          })),
        });
        await tx.quote.updateMany({
          where: {
            ...quoteScope.every("this command has just made this quote"),
            id: quote.id,
            organizationId,
          },
          data: { currentVersionId: version.id },
        });
        await startWorkflow(tx, quoteWorkflow, context, version.id);
        await emit(
          "quotes.created",
          {
            quoteId: quote.id,
            number,
            versionId: version.id,
            versionNumber: FIRST_VERSION,
          },
          { tx },
        );
        return { success: true, data: { id: quote.id } };
      }),
    );
  },
});

export async function createQuoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createQuote, input, confirmation);
}
