import { existsSync } from "node:fs";
import path from "node:path";
import { moduleJobs, moduleSubscribers } from "@/server-registry.generated";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { z } from "zod";

export const jobsInstalled = existsSync(
  path.join(process.cwd(), "src/features/jobs/module.ts"),
);

interface TablesOfJobs {
  jobOutbox: { findMany(args: unknown): Promise<{ job: string }[]> };
}

// WHY: this model exists only with the jobs module; projects without it still type-check.
const { jobOutbox } = prisma as unknown as TablesOfJobs;

export const queue = { refuses: true, refusesOnly: "" };
export const refusedJobs: string[] = [];

function probeOfQueue(event: string) {
  return {
    id: `probe.queue-${event}`,
    queued: {
      job: "probe.contacts-changed",
      payload: () => {
        if (queue.refuses || queue.refusesOnly === event) {
          refusedJobs.push(event);
          throw new Error("the queue refuses the job");
        }
        return { event };
      },
    },
  };
}

export function queueJobOfEvents(events: string[]): void {
  (moduleSubscribers as unknown as object[]).push({
    module: "probe",
    value: Object.fromEntries(
      events.map((event) => [event, probeOfQueue(event)]),
    ),
  });
  (moduleJobs as unknown as object[]).push({
    module: "probe",
    value: {
      "probe.contacts-changed": {
        scope: "organization",
        payload: z.object({ event: z.string() }),
        run: () => undefined,
      },
    },
  });
}

export function refuseJobs(): void {
  refusedJobs.length = 0;
  queue.refuses = true;
  queue.refusesOnly = "";
}

export function queuedJobs(): Promise<{ job: string }[]> {
  return withoutTenantScope("test: every job in the outbox", () =>
    jobOutbox.findMany({ select: { job: true } }),
  );
}
