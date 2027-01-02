"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteEntrySchema } from "../../contracts/entry.schemas";
import { findEntryToChange } from "../find-entry";

const deleteEntry = defineCommand({
  key: "contacts.delete-entry",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: deleteEntrySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.entry-deleted"],
  run: (input, context, emit): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { companyId, personId } = await findEntryToChange(
        tx,
        context,
        input,
      );
      const own = { id: input.id, organizationId: context.organizationId };
      const { count } = await tx.contactEntry.deleteMany({
        where: { ...own, ...unchangedSince(input.version) },
      });
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.contactEntry.count({ where: own }),
        );
      }
      await emit(
        "contacts.entry-deleted",
        { entryId: input.id, companyId, personId },
        { tx },
      );
      return { success: true };
    }),
});

export async function deleteEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteEntry, input, confirmation);
}
