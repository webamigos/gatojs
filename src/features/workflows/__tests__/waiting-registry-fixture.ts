import {
  defineWorkflows,
  registered,
  type RegisteredWorkflow,
  type WorkflowRegistration,
} from "../register";
import { invoiceWorkflow } from "./invoice-workflow-fixture";
import { orderWorkflow } from "./order-workflow-fixture";
import { requestsRegistry } from "./requests-module-fixture";

type Registration = WorkflowRegistration<"Invitation">;

const EVENT = "requests.request-transitioned" as never;

const waiting = {
  invoices: [] as readonly RegisteredWorkflow[],
  requests: [] as readonly RegisteredWorkflow[],
  removed: [] as readonly RegisteredWorkflow[],
};

export function invoices(
  overrides: Partial<Registration> = {},
): RegisteredWorkflow {
  return registered({
    workflow: invoiceWorkflow,
    labelKey: "invoice",
    event: EVENT,
    describe: ({ id, role }: { id: string; role: string }) => ({
      label: `FV ${role}`,
      href: `/invoices/${id}`,
    }),
    ...overrides,
  });
}

export function orders(
  overrides: Partial<Registration> = {},
): RegisteredWorkflow {
  return registered({
    workflow: orderWorkflow,
    labelKey: "order",
    event: EVENT,
    describe: ({ id, role }: { id: string; role: string }) => ({
      label: `PO ${role}`,
      href: `/orders/${id}`,
    }),
    ...overrides,
  });
}

export function registerOnly({
  invoices: ofInvoices = [],
  requests: ofRequests = [],
  removed: ofRemoved = [],
}: {
  invoices?: RegisteredWorkflow[];
  requests?: RegisteredWorkflow[];
  removed?: RegisteredWorkflow[];
}): void {
  waiting.invoices = defineWorkflows(ofInvoices);
  waiting.requests = defineWorkflows(ofRequests);
  waiting.removed = defineWorkflows(ofRemoved);
}

export function registerEverything(): void {
  registerOnly({ invoices: [invoices()], requests: [orders()] });
}

export function waitingRegistry() {
  return {
    ...requestsRegistry(),
    moduleWorkflows: [
      {
        module: "requests",
        value: { load: async () => ({ workflows: waiting.requests }) },
      },
      {
        module: "invoices",
        value: { load: async () => ({ workflows: waiting.invoices }) },
      },
      {
        module: "removed",
        value: { load: async () => ({ workflows: waiting.removed }) },
      },
    ],
  };
}
