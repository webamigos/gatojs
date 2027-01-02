"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { addEntrySchema } from "../../contracts/entry.schemas";
import { momentOfEntry } from "../entry-rules";
import { planFollowUp } from "../plan-follow-up";
import { requireCompany, requirePerson } from "../references";
import { writeEntry } from "../write-entry";

const addEntry = defineCommand({
  key: "contacts.add-entry",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: addEntrySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.entry-added", "contacts.follow-up-added"],
  run: (
    { kind, text, occurredAt, companyId, personId, followUp },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      const moment = momentOfEntry(occurredAt, new Date());
      if (companyId !== null) {
        await requireCompany(tx, context, companyId);
      }
      if (personId !== null) {
        await requirePerson(tx, context, personId);
      }
      const parties = { companyId, personId };
      const entry = await writeEntry(tx, context, {
        kind,
        text,
        occurredAt: moment,
        ...parties,
      });
      await emit(
        "contacts.entry-added",
        { entryId: entry.id, ...parties, kind },
        { tx },
      );
      if (followUp !== undefined) {
        const planned = await planFollowUp(tx, context, followUp, parties);
        await emit("contacts.follow-up-added", planned, { tx });
      }
      return { success: true, data: entry };
    }),
});

export async function addEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(addEntry, input, confirmation);
}
