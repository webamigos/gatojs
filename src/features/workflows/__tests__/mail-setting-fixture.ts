import { z } from "zod";
import type { DomainEvent } from "@/shared/lib/events/define-events";
import type { JobRuntime } from "@/shared/lib/jobs/runtime";
import { waitingConfig } from "./waiting-access-fixture";
import { waitingRegistry } from "./waiting-registry-fixture";

export const settingEvents: DomainEvent[] = [];

export const settingQueue = { isDown: false };

const queueRuntime: JobRuntime = {
  via: "outbox",
  enqueue: async () => {
    if (settingQueue.isDown) {
      throw new Error("the queue is down");
    }
    return { outboxId: "1", duplicate: false };
  },
};

export async function settingRegistry() {
  const { events } = await import("../events");
  return {
    ...waitingRegistry(),
    gatoConfig: waitingConfig,
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({}),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [queueRuntime],
    moduleEvents: [{ module: "workflows", value: events }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "workflows.waiting-mail-changed": [
            {
              id: "probe.waiting-mail-changed",
              run: (event: DomainEvent) => {
                settingEvents.push(event);
              },
            },
            {
              id: "probe.waiting-mail-queued",
              queued: { job: "probe.record", payload: () => ({}) },
            },
          ],
        },
      },
    ],
  };
}
