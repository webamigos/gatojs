"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { addFollowUpReasonsSchema } from "../../contracts/follow-up.schemas";
import { nameKeyOf } from "../name-key";

// WHY: a name that is already on the list stays as it is, so two people can click at once.
const addFollowUpReasons = defineCommand({
  key: "contacts.add-follow-up-reasons",
  module: "contacts",
  access: "module",
  permission: "contacts.manage",
  input: addFollowUpReasonsSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-reason-saved"],
  run: (
    { names },
    { organizationId },
    emit,
  ): Promise<OperationResult<{ added: number }>> =>
    prisma.$transaction(async (tx) => {
      const added = await tx.followUpReason.createManyAndReturn({
        data: names.map((name) => ({
          organizationId,
          name,
          nameKey: nameKeyOf(name),
        })),
        skipDuplicates: true,
        select: { id: true },
      });
      for (const { id } of added) {
        await emit("contacts.follow-up-reason-saved", { reasonId: id }, { tx });
      }
      return { success: true, data: { added: added.length } };
    }),
});

export async function addFollowUpReasonsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ added: number }>> {
  return runCommand(addFollowUpReasons, input, confirmation);
}
