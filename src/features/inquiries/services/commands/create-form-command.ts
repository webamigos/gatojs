"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createFormSchema } from "../../contracts/form.schemas";
import { createFormKey } from "../form-address";
import { areMembers } from "../members";

const createForm = defineCommand({
  key: "inquiries.create-form",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: createFormSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.form-changed"],
  run: (
    fields,
    { organizationId },
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      if (!(await areMembers(tx, organizationId, fields.notifiedUserIds))) {
        return failure("inquiries.owner-not-member");
      }
      const form = await tx.inquiryForm.create({
        data: { ...fields, organizationId, key: createFormKey() },
        select: { id: true },
      });
      await emit(
        "inquiries.form-changed",
        { formId: form.id, change: "created" },
        { tx },
      );
      return { success: true, data: form };
    }),
});

export async function createFormCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createForm, input, confirmation);
}
