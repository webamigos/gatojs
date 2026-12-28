import { runTransition } from "../api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "../contracts/transition.schemas";
import type { WorkflowTransaction } from "../define-workflow";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { EventName } from "@/shared/lib/events/define-events";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import { probe } from "./requests-module-fixture";

type EmitTransition = (
  name: string,
  payload: StatusTransition,
  options: { tx: WorkflowTransaction },
) => Promise<void>;

const transitionInvoice = defineCommand({
  key: "requests.transition",
  module: "requests",
  access: "module",
  input: transitionInputSchema,
  failureCode: "requests.transition-failed",
  deniedCode: "core.denied",
  events: ["requests.request-transitioned" as EventName],
  run: (input, context, emit) =>
    runTransition(invoiceWorkflow, context, input, (tx, change) =>
      (emit as unknown as EmitTransition)(
        "requests.request-transitioned",
        change,
        { tx },
      ),
    ),
});

export function transitionInvoiceAs(
  person: {
    userId: string;
    organizationId: string;
    role?: string;
    impersonatedBy?: string | null;
  },
  input: unknown,
  confirmation?: unknown,
) {
  probe.session = {
    user: { id: person.userId, role: person.role ?? "user" },
    session: {
      id: "session-1",
      activeOrganizationId: person.organizationId,
      impersonatedBy: person.impersonatedBy ?? null,
    },
  };
  return runCommand(transitionInvoice, input, confirmation);
}
