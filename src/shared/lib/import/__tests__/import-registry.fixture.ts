import { z } from "zod";
import type { AuditEvent } from "@/shared/lib/audit";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import type { JobOutboxEntry } from "@/shared/lib/jobs/runtime";

export const delivered: AnyDomainEvent[] = [];
export const enqueued: JobOutboxEntry[] = [];
export const audited: AuditEvent[] = [];
export const auditProbe = {
  beforeRecord: async (): Promise<void> => undefined,
};

export function resetRegistryProbe(): void {
  delivered.length = 0;
  enqueued.length = 0;
  audited.length = 0;
  auditProbe.beforeRecord = async () => undefined;
}

// WHY: core tests also run in projects without the jobs, webhooks and audit-logs modules, so
// this registry declares one job, two subscribers and one audit sink that only record.
export function recordingRegistry() {
  return {
    auditSinks: [
      async (event: AuditEvent) => {
        await auditProbe.beforeRecord();
        audited.push(event);
      },
    ],
    jobRuntimes: [
      {
        enqueue: async (entry: JobOutboxEntry) => {
          enqueued.push(entry);
          return { outboxId: "outbox-1", duplicate: false };
        },
      },
    ],
    moduleSchedules: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.sync": {
            scope: "organization",
            payload: z.object({ invitationId: z.string() }),
            run: () => undefined,
          },
        },
      },
      {
        module: "jobs",
        value: {
          "jobs.send-mail": {
            scope: "organization",
            payload: z.object({ to: z.string(), subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "users.invitation-canceled": [
            {
              id: "probe.direct",
              run: async (event: AnyDomainEvent) => {
                delivered.push(event);
              },
            },
            {
              id: "probe.queued",
              queued: {
                job: "probe.sync",
                payload: (event: AnyDomainEvent) => event.payload,
              },
            },
          ],
        },
      },
    ],
  };
}

// WHY: mail, jobs and events import the registry while it is still loading, so a module mock that
// spreads the real one reaches only some of them; its arrays are the same object for all of them.
export async function recordInTheRealRegistry(): Promise<void> {
  const registry: Record<string, unknown> =
    await import("@/server-registry.generated");
  for (const [name, entries] of Object.entries(recordingRegistry())) {
    const real = registry[name] as unknown[];
    real.splice(0, real.length, ...entries);
  }
}
