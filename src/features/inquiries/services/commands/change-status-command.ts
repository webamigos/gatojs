"use server";

import { runTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { changeStatusSchema } from "../../contracts/inquiry.schemas";
import { inquiryWorkflow } from "../../inquiry-workflow";

const changeStatus = defineCommand({
  key: "inquiries.change-status",
  module: "inquiries",
  access: "module",
  permission: "inquiries.edit",
  input: changeStatusSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.status-changed"],
  run: (input, context, emit): Promise<OperationResult<StatusTransition>> =>
    runTransition(inquiryWorkflow, context, input, (tx, change) =>
      emit("inquiries.status-changed", change, { tx }),
    ),
});

export async function changeStatusCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<StatusTransition>> {
  return runCommand(changeStatus, input, confirmation);
}
