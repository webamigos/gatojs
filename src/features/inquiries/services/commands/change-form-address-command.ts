"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { formIdSchema } from "../../contracts/form.schemas";
import { createFormKey } from "../form-address";

const changeFormAddress = defineCommand({
  key: "inquiries.change-form-address",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: formIdSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.form-changed"],
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function changeFormAddressCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(changeFormAddress, input, confirmation);
}
