"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createPersonSchema } from "../../contracts/person.schemas";
import { addPerson } from "../add-contact";

const createPerson = defineCommand({
  key: "contacts.create-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: createPersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-created", "contacts.person-linked"],
  run: (person, context, emit): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => ({
      success: true,
      data: await addPerson(tx, context, emit, person),
    })),
});

export async function createPersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createPerson, input, confirmation);
}
