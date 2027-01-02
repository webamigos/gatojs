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
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function deleteEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteEntry, input, confirmation);
}
