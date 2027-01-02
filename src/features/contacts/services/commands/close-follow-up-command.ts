"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { closeFollowUpSchema } from "../../contracts/close-follow-up.schemas";
import { isMember } from "../company-owner";
import { findFollowUpToChange } from "../find-follow-up";
import { planFollowUp } from "../plan-follow-up";
import { writeEntry } from "../write-entry";

const closeFollowUp = defineCommand({
  key: "contacts.close-follow-up",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: closeFollowUpSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: [
    "contacts.follow-up-closed",
    "contacts.entry-added",
    "contacts.follow-up-added",
  ],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function closeFollowUpCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(closeFollowUp, input, confirmation);
}
