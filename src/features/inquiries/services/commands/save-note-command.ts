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
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function saveNoteCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(saveNote, input, confirmation);
}
