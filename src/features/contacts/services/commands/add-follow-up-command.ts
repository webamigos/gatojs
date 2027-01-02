"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { addFollowUpSchema } from "../../contracts/follow-up.schemas";
import { planFollowUp } from "../plan-follow-up";
import { requireCompany, requirePerson } from "../references";

const addFollowUp = defineCommand({
  key: "contacts.add-follow-up",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: addFollowUpSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-added"],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function addFollowUpCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(addFollowUp, input, confirmation);
}
