import type { TraceCarrier } from "@gatojs/observability";
import { z } from "zod";
import type { JobCause } from "./cause";
import type { JobPayloadSchema, JobScope } from "./define-jobs";
import type { JobOrigin } from "./runtime";

export const envelopeSchema = z.strictObject({
  v: z.literal(1),
  organizationId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  serviceMode: z.boolean(),
  cause: z.literal("jobs.failed").nullable(),
  trace: z
    .strictObject({
      traceparent: z.string(),
      tracestate: z.string().optional(),
    })
    .nullable(),
  failedReportedAt: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
});

export type JobEnvelope = z.infer<typeof envelopeSchema>;

export class JobPayloadMismatchError extends Error {
  name = "JobPayloadMismatchError";

  constructor(job: string) {
    super(`payload does not match ${job} v1`);
  }
}

interface EnvelopeJob {
  name: string;
  definition: { scope: JobScope; payload: JobPayloadSchema };
}

export function buildEnvelope(
  origin: JobOrigin,
  payload: Record<string, unknown>,
  meta: { trace: TraceCarrier | null; cause: JobCause | null },
): JobEnvelope {
  return {
    v: 1,
    organizationId: origin.organizationId,
    actorUserId: origin.actorUserId,
    serviceMode: origin.serviceMode,
    cause: meta.cause,
    trace: meta.trace,
    failedReportedAt: null,
    payload,
  };
}

export function matchesScope(
  scope: JobScope,
  organizationId: string | null,
): boolean {
  return (scope === "organization") === (organizationId !== null);
}

export function parseEnvelope(
  job: EnvelopeJob,
  data: unknown,
): { envelope: JobEnvelope; payload: Record<string, unknown> } {
  const envelope = envelopeSchema.safeParse(data);
  if (
    !envelope.success ||
    !matchesScope(job.definition.scope, envelope.data.organizationId)
  ) {
    throw new JobPayloadMismatchError(job.name);
  }
  const payload = job.definition.payload.safeParse(envelope.data.payload);
  if (!payload.success) {
    throw new JobPayloadMismatchError(job.name);
  }
  return { envelope: envelope.data, payload: payload.data };
}
