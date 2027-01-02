"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { saveNoteSchema } from "../../contracts/inquiry.schemas";

const saveNote = defineCommand({
  key: "inquiries.save-note",
  module: "inquiries",
  access: "module",
  permission: "inquiries.edit",
  input: saveNoteSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.note-saved"],
  run: (
    { id, note, noteBefore },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const own = { id, organizationId };
      const { count } = await tx.inquiry.updateMany({
        where: { ...own, note: noteBefore },
        data: { note },
      });
      if (count === 0) {
        const isFound = (await tx.inquiry.count({ where: own })) > 0;
        return failure(isFound ? "core.record-changed" : "inquiries.not-found");
      }
      await emit("inquiries.note-saved", { inquiryId: id }, { tx });
      return { success: true };
    }),
});

export async function saveNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(saveNote, input, confirmation);
}
