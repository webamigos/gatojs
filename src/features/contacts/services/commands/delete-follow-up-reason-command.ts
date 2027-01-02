"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteFollowUpReasonSchema } from "../../contracts/follow-up.schemas";
import { refuseBrokenConstraint } from "../refusal";

const deleteFollowUpReason = defineCommand({
  key: "contacts.delete-follow-up-reason",
  module: "contacts",
  access: "module",
  permission: "contacts.manage",
  input: deleteFollowUpReasonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-reason-deleted"],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function deleteFollowUpReasonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteFollowUpReason, input, confirmation);
}
