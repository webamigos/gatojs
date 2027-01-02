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
  run: (
    { id, name },
    { organizationId },
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    refuseBrokenConstraint("unique", "contacts.reason-name-taken", () =>
      prisma.$transaction(async (tx) => {
        const values = { name, nameKey: nameKeyOf(name) };
        if (id === undefined) {
          const added = await tx.followUpReason.create({
            data: { ...values, organizationId },
            select: { id: true },
          });
          await emit(
            "contacts.follow-up-reason-saved",
            { reasonId: added.id },
            { tx },
          );
          return { success: true, data: added };
        }
        const { count } = await tx.followUpReason.updateMany({
          where: { id, organizationId },
          data: values,
        });
        if (count === 0) {
          return failure("contacts.reason-not-found");
        }
        await emit("contacts.follow-up-reason-saved", { reasonId: id }, { tx });
        return { success: true, data: { id } };
      }),
    ),
});

export async function saveFollowUpReasonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(saveFollowUpReason, input, confirmation);
}
