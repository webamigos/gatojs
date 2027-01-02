"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { saveFollowUpReasonSchema } from "../../contracts/follow-up.schemas";
import { nameKeyOf } from "../name-key";
import { refuseBrokenConstraint } from "../refusal";

const saveFollowUpReason = defineCommand({
  key: "contacts.save-follow-up-reason",
  module: "contacts",
  access: "module",
  permission: "contacts.manage",
  input: saveFollowUpReasonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-reason-saved"],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function saveFollowUpReasonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(saveFollowUpReason, input, confirmation);
}
