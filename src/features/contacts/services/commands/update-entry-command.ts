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
import { changedEntryFields, momentOfEntry } from "../entry-rules";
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
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function updateEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateEntry, input, confirmation);
}
