"use server";

import { nextNumber, withUniqueNumber } from "@/features/numbering/api";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createQuoteSchema } from "../../contracts/quote.schemas";
import { quoteNumbering } from "../../numberings";
import { draftContent } from "../draft-content";
import { insertVersion } from "../insert-version";
import { assertNewParties } from "../quote-parties";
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
        const { organizationId } = context;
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
        const versionId = await insertVersion(tx, context, {
          quote: { id: quote.id, number },
          versionNumber: FIRST_VERSION,
          content,
        });
        await emit(
          "quotes.created",
          {
            quoteId: quote.id,
            number,
            versionId,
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
