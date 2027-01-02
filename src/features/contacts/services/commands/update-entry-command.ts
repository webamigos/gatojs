"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateEntrySchema } from "../../contracts/entry.schemas";
import { momentOfEntry } from "../entry-rules";
import { findEntryToChange } from "../find-entry";
import { requireCompany, requirePerson } from "../references";

const updateEntry = defineCommand({
  key: "contacts.update-entry",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: updateEntrySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.entry-updated"],
  run: (
    { id, version, kind, text, occurredAt, companyId, personId },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      const saved = await findEntryToChange(tx, context, { id, version });
      const typed = {
        kind,
        text,
        occurredAt: momentOfEntry(occurredAt, saved.occurredAt),
        companyId,
        personId,
      };
      const changedFields = Object.entries(typed)
        .filter(
          ([field, value]) =>
            String(value) !== String(saved[field as keyof typeof typed]),
        )
        .map(([field]) => field);
      if (changedFields.length === 0) {
        return { success: true };
      }
      if (companyId !== null && companyId !== saved.companyId) {
        await requireCompany(tx, context, companyId);
      }
      if (personId !== null && personId !== saved.personId) {
        await requirePerson(tx, context, personId);
      }
      const own = { id, organizationId };
      const { count } = await tx.contactEntry.updateMany({
        where: { ...own, ...unchangedSince(version) },
        data: typed,
      });
      // WHY: the person may have been erased meanwhile, and the entry went away with them.
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.contactEntry.count({ where: own }),
        );
      }
      await emit(
        "contacts.entry-updated",
        { entryId: id, companyId, personId, changedFields },
        { tx },
      );
      return { success: true };
    }),
});

export async function updateEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateEntry, input, confirmation);
}
