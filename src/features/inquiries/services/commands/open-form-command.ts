"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { formIdSchema } from "../../contracts/form.schemas";

const openForm = defineCommand({
  key: "inquiries.open-form",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: formIdSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.form-changed"],
  run: ({ id }, { organizationId }, emit): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { count } = await tx.inquiryForm.updateMany({
        where: { id, organizationId, closedAt: { not: null } },
        data: { closedAt: null },
      });
      if (count === 0) {
        const left = await tx.inquiryForm.count({
          where: { id, organizationId },
        });
        return left === 0
          ? failure("core.record-not-found")
          : { success: true };
      }
      await emit(
        "inquiries.form-changed",
        { formId: id, change: "opened" },
        { tx },
      );
      return { success: true };
    }),
});

export async function openFormCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(openForm, input, confirmation);
}
