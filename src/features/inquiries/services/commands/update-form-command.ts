"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateFormSchema } from "../../contracts/form.schemas";
import { areMembers } from "../members";

const updateForm = defineCommand({
  key: "inquiries.update-form",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: updateFormSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.form-changed"],
  run: (
    { id, version, ...fields },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      if (!(await areMembers(tx, organizationId, fields.notifiedUserIds))) {
        return failure("inquiries.owner-not-member");
      }
      const { count } = await tx.inquiryForm.updateMany({
        where: { id, organizationId, ...unchangedSince(version) },
        data: fields,
      });
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.inquiryForm.count({ where: { id, organizationId } }),
        );
      }
      await emit(
        "inquiries.form-changed",
        { formId: id, change: "updated" },
        { tx },
      );
      return { success: true };
    }),
});

export async function updateFormCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateForm, input, confirmation);
}
