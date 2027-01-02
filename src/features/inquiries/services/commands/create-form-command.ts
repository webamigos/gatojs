"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createFormSchema } from "../../contracts/form.schemas";
import { createFormKey } from "../form-address";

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
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function createFormCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createForm, input, confirmation);
}
