import { createEnv } from "@gatojs/env";
import { z } from "zod";
import type { AuditEvent } from "@/shared/lib/audit";
import type { DomainEvent } from "@/shared/lib/events/define-events";
import type { JobOutboxEntry, JobRuntime } from "@/shared/lib/jobs/runtime";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { statusTransitionEvent } from "../contracts/transition.schemas";

interface RequestSession {
  user: { id: string; role: string };
  session: {
    id: string;
    activeOrganizationId: string;
    impersonatedBy: string | null;
  };
}

export const probe = {
  session: null as RequestSession | null,
  audits: [] as AuditEvent[],
  onAudit: async (): Promise<void> => undefined,
  events: [] as DomainEvent[],
  onEvent: async (): Promise<void> => undefined,
  jobs: [] as JobOutboxEntry[],
  queueIsDown: false,
  reset(): void {
    probe.session = null;
    probe.audits.length = 0;
    probe.onAudit = async () => undefined;
    probe.events.length = 0;
    probe.onEvent = async () => undefined;
    probe.jobs.length = 0;
    probe.queueIsDown = false;
  },
};

export const requestsModule: ModuleDef = {
  key: "requests",
  nav: [],
  routePrefixes: [],
  requires: ["workflows"],
  commands: ["requests.transition"],
};

const queue: JobRuntime = {
  via: "outbox",
  async enqueue(entry, { tx }) {
    if (tx === undefined) {
      throw new Error("the job must join the transaction");
    }
    if (probe.queueIsDown) {
      throw new Error("the queue is down");
    }
    probe.jobs.push(entry);
    return { outboxId: "outbox-1", duplicate: false };
  },
};

export function requestsRegistry() {
  return {
    gatoConfig: {},
    env: createEnv([]),
    authPlugins: [],
    auditSinks: [
      async (event: AuditEvent) => {
        probe.audits.push(event);
        await probe.onAudit();
      },
    ],
    logSinks: [],
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [
      {
        module: "requests",
        value: { "requests.request-transitioned": statusTransitionEvent },
      },
    ],
    moduleJobs: [
      {
        module: "requests",
        value: {
          "requests.notify": {
            scope: "organization",
            payload: z.object({ recordId: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [queue],
    moduleSubscribers: [
      {
        module: "requests",
        value: {
          "requests.request-transitioned": [
            {
              id: "requests.plain",
              run: async (event: DomainEvent) => {
                probe.events.push(event);
                await probe.onEvent();
              },
            },
            {
              id: "requests.queued",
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
