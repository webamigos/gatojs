import type { DomainEvent } from "@/shared/lib/events/define-events";
import { waitingConfig } from "./waiting-access-fixture";
import { waitingRegistry } from "./waiting-registry-fixture";

export const settingEvents: DomainEvent[] = [];

export async function settingRegistry() {
  const { events } = await import("../events");
  return {
    ...waitingRegistry(),
    gatoConfig: waitingConfig,
    moduleJobs: [],
    jobRuntimes: [],
    moduleEvents: [{ module: "workflows", value: events }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "workflows.waiting-mail-changed": {
            id: "probe.waiting-mail-changed",
            run: (event: DomainEvent) => {
              settingEvents.push(event);
            },
          },
        },
      },
    ],
  };
}
