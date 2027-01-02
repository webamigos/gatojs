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
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function addEntryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(addEntry, input, confirmation);
}
