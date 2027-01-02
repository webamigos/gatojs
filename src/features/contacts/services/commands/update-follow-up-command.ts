"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { OperationResult } from "@/shared/types/common";
import { updateFollowUpSchema } from "../../contracts/follow-up.schemas";
import { findFollowUpToChange } from "../find-follow-up";
import {
  assertAssigneeIsMember,
  assertDueOn,
  assertReasonExists,
} from "../follow-up-rules";

const CHANGEABLE = ["dueOn", "reasonId", "note", "assigneeId"] as const;

const updateFollowUp = defineCommand({
  key: "contacts.update-follow-up",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: updateFollowUpSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-updated"],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function updateFollowUpCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateFollowUp, input, confirmation);
}
