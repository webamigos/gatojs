"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { saveGroupSchema } from "../../contracts/group.schemas";
import { nameKeyOf } from "../name-key";
import { refuseBrokenConstraint } from "../refusal";

const saveGroup = defineCommand({
  key: "contacts.save-group",
  module: "contacts",
  access: "module",
  permission: "contacts.manage",
  input: saveGroupSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.group-saved"],
  run: (
    { id, name },
    { organizationId },
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    refuseBrokenConstraint("unique", "contacts.group-name-taken", () =>
      prisma.$transaction(async (tx) => {
        const values = { name, nameKey: nameKeyOf(name) };
        if (id === undefined) {
          const added = await tx.companyGroup.create({
            data: { ...values, organizationId },
            select: { id: true },
          });
          await emit("contacts.group-saved", { groupId: added.id }, { tx });
          return { success: true, data: added };
        }
        const { count } = await tx.companyGroup.updateMany({
          where: { id, organizationId },
          data: values,
        });
        if (count === 0) {
          return failure("contacts.group-not-found");
        }
        await emit("contacts.group-saved", { groupId: id }, { tx });
        return { success: true, data: { id } };
      }),
    ),
});

export async function saveGroupCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(saveGroup, input, confirmation);
}
