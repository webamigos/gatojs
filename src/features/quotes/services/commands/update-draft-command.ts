"use server";

import { auditActor, trackAudit } from "@/shared/lib/audit";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateDraftSchema } from "../../contracts/quote.schemas";
import { draftContent } from "../draft-content";
import { findDraft } from "../find-version";
import { refusal } from "../quote-client";
import { assertNewParties } from "../quote-parties";
import { quoteScope } from "../quote-scope";
import { assertValidUntil } from "../validity";

const updateDraft = defineCommand({
  key: "quotes.update-draft",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: updateDraftSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.draft-updated"],
  run: async (
    { versionId, version, ...values },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    const { organizationId } = context;
    assertValidUntil(context, values.validUntil);
    const change = { quoteId: "", before: "", after: "" };
    const result = await prisma.$transaction(
      async (tx): Promise<OperationResult<void>> => {
        const draft = await findDraft(tx, context, versionId);
        const { quote } = draft;
        const isSameCompany = values.companyId === quote.companyId;
        const isSameCustomer =
          isSameCompany &&
          (values.companyId !== null || values.personId === quote.personId);
        if (
          quote.wasSent &&
          !(isSameCustomer && values.currency === quote.currency)
        ) {
          throw refusal("core.invalid-input");
        }
        await assertNewParties(tx, context, values, quote);
        const content = await draftContent(tx, context, values, {
          mayCompanyBeArchived: isSameCompany,
        });
        const active = { id: versionId, organizationId };
        const { count } = await tx.quoteVersion.updateMany({
          where: { ...active, ...unchangedSince(version) },
          data: content.version,
        });
        if (count === 0) {
          return recordChangedOrNotFound(() =>
            tx.quoteVersion.count({ where: active }),
          );
        }
        await tx.quoteItem.deleteMany({
          where: { versionId, organizationId },
        });
        await tx.quoteItem.createMany({
          data: content.items.map((item) => ({ ...item, versionId })),
        });
        const { companyId, personId, ownerId, currency } = values;
        await tx.quote.updateMany({
          where: quoteScope.where(context, { id: quote.id, organizationId }),
          data: {
            companyId,
            currency,
            // WHY: a person or a salesperson removed meanwhile must not come back with the form.
            ...(personId === quote.personId ? {} : { personId }),
            ...(ownerId === quote.ownerId ? {} : { ownerId }),
          },
        });
        await emit(
          "quotes.draft-updated",
          {
            quoteId: quote.id,
            number: quote.number,
            versionId,
            versionNumber: draft.versionNumber,
          },
          { tx },
        );
        Object.assign(change, {
          quoteId: quote.id,
          before: draft.gross,
          after: content.version.gross,
        });
        return { success: true };
      },
    );
    if (result.success) {
      await trackAudit({
        ...auditActor(context),
        action: "quotes.draft-updated",
        entityType: "quotes.quote",
        entityId: change.quoteId,
        oldData: { gross: change.before },
        newData: { gross: change.after },
      });
    }
    return result;
  },
});

export async function updateDraftCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateDraft, input, confirmation);
}
