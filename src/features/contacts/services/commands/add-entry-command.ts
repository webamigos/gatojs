"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { addEntrySchema } from "../../contracts/entry.schemas";
import { momentOfEntry } from "../entry-rules";
import { requireCompany, requirePerson } from "../references";

const addEntry = defineCommand({
  key: "contacts.add-entry",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: addEntrySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.entry-added"],
  run: (
    { kind, text, occurredAt, companyId, personId },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId, userId } = context;
      const moment = momentOfEntry(occurredAt, new Date());
      if (companyId !== null) {
        await requireCompany(tx, context, companyId);
      }
      if (personId !== null) {
        await requirePerson(tx, context, personId);
      }
      const author = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { name: true },
      });
      const entry = await tx.contactEntry.create({
        data: {
          organizationId,
          kind,
          text,
          occurredAt: moment,
          companyId,
          personId,
          authorId: userId,
          authorName: author.name,
        },
        select: { id: true },
      });
      await emit(
        "contacts.entry-added",
        { entryId: entry.id, companyId, personId, kind },
        { tx },
      );
      return { success: true, data: entry };
    }),
});

export async function addEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(addEntry, input, confirmation);
}
