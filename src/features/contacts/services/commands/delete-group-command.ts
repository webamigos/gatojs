"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteGroupSchema } from "../../contracts/group.schemas";
import { refuseBrokenConstraint } from "../refusal";

const deleteGroup = defineCommand({
  key: "contacts.delete-group",
  module: "contacts",
  access: "module",
  permission: "contacts.manage",
  input: deleteGroupSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.group-deleted"],
  run: ({ id }, { organizationId }, emit): Promise<OperationResult<void>> =>
    refuseBrokenConstraint("reference", "contacts.group-in-use", () =>
      prisma.$transaction(async (tx) => {
        const { count } = await tx.companyGroup.deleteMany({
          where: { id, organizationId },
        });
        if (count === 0) {
          return failure("contacts.group-not-found");
        }
        await emit("contacts.group-deleted", { groupId: id }, { tx });
        return { success: true };
      }),
    ),
});

export async function deleteGroupCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(deleteGroup, input, confirmation);
}
