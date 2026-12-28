import type { DomainEvent } from "@/shared/lib/events/define-events";
import type { JobRuntime } from "@/shared/lib/jobs/runtime";
import { statusTransitionEvent } from "../contracts/transition.schemas";
import { digestRegistry, mailRuntime } from "./digest-registry-fixture";
import { probe, requestsRegistry } from "./requests-module-fixture";

const INVOICE_EVENT = "invoices.invoice-transitioned";

const [eventRuntime] = requestsRegistry().jobRuntimes;

const runtime: JobRuntime = {
  via: "outbox",
  enqueue: (entry, options) =>
    (entry.job === "jobs.send-mail" ? mailRuntime : eventRuntime).enqueue(
      entry,
      options,
    ),
};

export function expiryRegistry() {
  const requests = requestsRegistry();
  const digest = digestRegistry();
  return {
    ...digest,
    jobRuntimes: [runtime],
    moduleJobs: [...requests.moduleJobs, ...digest.moduleJobs],
    moduleEvents: [
      ...requests.moduleEvents,
      { module: "invoices", value: { [INVOICE_EVENT]: statusTransitionEvent } },
    ],
    moduleSubscribers: [
      ...requests.moduleSubscribers,
      {
        module: "invoices",
        value: {
          [INVOICE_EVENT]: [
            {
              id: "invoices.plain",
              run: async (event: DomainEvent) => {
                probe.events.push(event);
                await probe.onEvent();
              },
            },
            {
              id: "invoices.queued",
              queued: {
                job: "requests.notify",
                payload: (event: { payload: { recordId: string } }) => ({
                  recordId: event.payload.recordId,
                }),
              },
            },
          ],
        },
      },
    ],
  };
}
