"use server";

import { runTransition } from "@/features/workflows/api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "@/features/workflows/contracts/transition.schemas";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { requestWorkflow } from "../../request-workflow";

const transitionRequest = defineCommand({
  key: "requests.transition",
  module: "requests",
  access: "module",
  input: transitionInputSchema,
  failureCode: "requests.transition-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.request-transitioned"],
  run: (input, context, emit) =>
    runTransition(requestWorkflow, context, input, (tx, change) =>
      emit("requests.request-transitioned", change, { tx }),
    ),
});

export async function transitionRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<StatusTransition>> {
  return runCommand(transitionRequest, input, confirmation);
}
