import type { Workflow, WorkflowTransition } from "../define-workflow";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import { orderWorkflow } from "./order-workflow-fixture";

type AutomaticTransition = Partial<WorkflowTransition<"Invitation">>;

function automatic(overrides: AutomaticTransition) {
  return {
    from: ["submitted"],
    to: "expired",
    permission: null,
    labelKey: "transition-expire",
    afterDays: 30,
    refuse: (_record: unknown, { userId }: { userId: string | null }) =>
      userId === null ? null : "invoices.only-automatic",
    ...overrides,
  };
}

export function withAutomatic(
  transitions: Record<string, AutomaticTransition>,
): Workflow<"Invitation"> {
  return {
    ...invoiceWorkflow,
    statuses: {
      ...invoiceWorkflow.statuses,
      expired: { labelKey: "status-expired", badge: "outline" },
      escalated: { labelKey: "status-escalated", badge: "warning" },
    },
    transitions: {
      ...invoiceWorkflow.transitions,
      ...Object.fromEntries(
        Object.entries(transitions).map(([name, overrides]) => [
          name,
          automatic(overrides),
        ]),
      ),
    },
  };
}

export function withExpiry(
  overrides: AutomaticTransition = {},
): Workflow<"Invitation"> {
  return withAutomatic({ expire: overrides });
}

export function withOrderExpiry(
  overrides: AutomaticTransition = {},
): Workflow<"Invitation"> {
  return {
    ...orderWorkflow,
    transitions: {
      ...orderWorkflow.transitions,
      close: automatic({ from: ["open"], to: "closed", ...overrides }),
    },
  };
}
