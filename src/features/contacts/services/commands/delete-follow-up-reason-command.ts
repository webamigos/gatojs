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
  run: ({ id }, { organizationId }, emit): Promise<OperationResult<void>> =>
    refuseBrokenConstraint("reference", "contacts.reason-in-use", () =>
      prisma.$transaction(async (tx) => {
        // WHY: nobody can change a closed follow-up, so it must not keep a reason for ever.
        await tx.followUp.updateMany({
          where: { organizationId, reasonId: id, closedAt: { not: null } },
          data: { reasonId: null },
        });
        const { count } = await tx.followUpReason.deleteMany({
          where: { id, organizationId },
        });
        if (count === 0) {
          return failure("contacts.reason-not-found");
        }
        await emit(
          "contacts.follow-up-reason-deleted",
          { reasonId: id },
          { tx },
        );
        return { success: true };
      }),
    ),
});

export async function deleteFollowUpReasonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteFollowUpReason, input, confirmation);
}
