import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { EventName } from "@/shared/lib/events/define-events";
import { runTransition } from "../api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { paidInvoiceWorkflow } from "./paid-invoice-workflow-fixture";
import { probe } from "./requests-module-fixture";

type EmitTransition = (
  name: string,
  payload: StatusTransition,
  options: { tx: WorkflowTransaction },
) => Promise<void>;

export const command = { workflow: paidInvoiceWorkflow as Workflow };

const transitionPaidInvoice = defineCommand({
  key: "requests.transition",
  module: "requests",
  access: "module",
  input: transitionInputSchema,
  failureCode: "requests.transition-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.request-transitioned" as EventName],
  run: (input, context, emit) =>
    runTransition(command.workflow, context, input, (tx, change) =>
      (emit as unknown as EmitTransition)(
        "requests.request-transitioned",
        change,
        { tx },
      ),
    ),
});

export function transitionPaidInvoiceAs(
  { userId, organizationId }: { userId: string; organizationId: string },
  input: unknown,
) {
  probe.session = {
    user: { id: userId, role: "user" },
    session: {
      id: "session-1",
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  };
  return runCommand(transitionPaidInvoice, input, undefined);
}
