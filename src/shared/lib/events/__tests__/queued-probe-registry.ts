import fs from "node:fs";
import path from "node:path";
import { createEnv } from "@gatojs/env";
import { vi } from "vitest";
import { z } from "zod";
import type { JobRuntime } from "@/shared/lib/jobs/runtime";
import type { AuditSink } from "@/shared/lib/audit";
import type { JobScope } from "@/shared/lib/jobs/define-jobs";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import type { EventMap } from "../define-events";

interface OutboxRow {
  organizationId: string | null;
  payload: { subject: string };
  transaction: string;
}

interface ObservedScope {
  at: "enqueue" | "delivery";
  scope: string | undefined;
}

export const jobsInstalled = fs.existsSync(
  path.join(process.cwd(), "src/features/jobs/module.ts"),
);

export const queuedProbe = {
  failAfterInsert: false,
  inserted: 0,
  delivered: [] as unknown[],
  scopes: [] as ObservedScope[],
  reset(): void {
    queuedProbe.failAfterInsert = false;
    queuedProbe.inserted = 0;
    queuedProbe.delivered.length = 0;
    queuedProbe.scopes.length = 0;
  },
};

async function installedRuntime(): Promise<JobRuntime> {
  // WHY: loaded on the first enqueue; loading the original registry in the mock factory binds
  // emit-event to the original subscribers instead of the probe's.
  const { jobRuntimes } = await vi.importActual<{
    jobRuntimes: readonly JobRuntime[];
  }>("@/server-registry.generated");
  return jobRuntimes[0];
}

const probeRuntime: JobRuntime = {
  via: "outbox",
  async enqueue(entry, options) {
    queuedProbe.scopes.push({
      at: "enqueue",
      scope: currentRequestOrganization(),
    });
    const runtime = await installedRuntime();
    const result = await runtime.enqueue(entry, options);
    queuedProbe.inserted += 1;
    if (queuedProbe.failAfterInsert) {
      throw new Error("failed after the outbox insert");
    }
    return result;
  },
};

export function queuedProbeRegistry(input: {
  module: string;
  declared: EventMap;
  subscribedTo: readonly string[];
  subjectField: string;
  jobScope?: JobScope;
  auditSinks?: readonly AuditSink[];
}) {
  const subscribersOf = (event: string) => [
    {
      id: `probe.plain-${event}`,
      run: (delivered: unknown) => {
        queuedProbe.delivered.push(delivered);
        queuedProbe.scopes.push({
          at: "delivery",
          scope: currentRequestOrganization(),
        });
      },
    },
    {
      id: `probe.queued-${event}`,
      queued: {
        job: "probe.record",
        payload: (emitted: { payload: Record<string, string> }) => ({
          subject: emitted.payload[input.subjectField],
        }),
      },
    },
  ];
  return {
    gatoConfig: {},
    env: createEnv([]),
    authPlugins: [],
    auditSinks: input.auditSinks ?? [],
    logSinks: [],
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleEvents: [{ module: input.module, value: input.declared }],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: input.jobScope ?? "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [probeRuntime],
    moduleSubscribers: [
      {
        module: "probe",
        value: Object.fromEntries(
          input.subscribedTo.map((event) => [event, subscribersOf(event)]),
        ),
      },
    ],
  };
}

// WHY: raw SQL, because the jobOutbox model exists only with the jobs module; projects
// without it still type-check these tests.
export async function outboxRows(): Promise<OutboxRow[]> {
  return withoutTenantScope("test: outbox rows of every organization", () =>
    prisma.$queryRawUnsafe<OutboxRow[]>(
      `SELECT organization_id::text AS "organizationId",
              envelope->'payload' AS "payload",
              xmin::text AS "transaction"
         FROM job_outbox
        WHERE job = 'probe.record'
        ORDER BY created_at`,
    ),
  );
}

export async function clearOutbox(): Promise<void> {
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
}

export async function writingTransaction(
  table: string,
  id: string,
): Promise<string | undefined> {
  const rows = await prisma.$queryRawUnsafe<{ transaction: string }[]>(
    `SELECT xmin::text AS "transaction" FROM "${table}" WHERE id = $1::uuid`,
    id,
  );
  return rows[0]?.transaction;
}
