import {
  createTraceState,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  TraceFlags,
  type Attributes,
  type Context,
  type SpanContext,
  type Tracer,
} from "@opentelemetry/api";
import type { JobEnvelope } from "@/shared/lib/jobs";

export interface JobSpanInput {
  job: string;
  jobId?: string;
  attempt: number;
  organizationId: string | null;
  trace: JobEnvelope["trace"];
}

const TRACEPARENT_PATTERN = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

export function parentContext(carrier: JobEnvelope["trace"]): Context {
  const match = TRACEPARENT_PATTERN.exec(carrier?.traceparent ?? "");
  if (match === null) {
    return ROOT_CONTEXT;
  }
  const [, traceId = "", spanId = "", flags = "00"] = match;
  const spanContext: SpanContext = {
    traceId,
    spanId,
    traceFlags: Number.parseInt(flags, 16) & TraceFlags.SAMPLED,
    isRemote: true,
    ...(carrier?.tracestate === undefined
      ? {}
      : { traceState: createTraceState(carrier.tracestate) }),
  };
  return trace.isSpanContextValid(spanContext)
    ? trace.setSpanContext(ROOT_CONTEXT, spanContext)
    : ROOT_CONTEXT;
}

function spanAttributes(input: JobSpanInput): Attributes {
  return {
    "gatojs.job.name": input.job,
    "gatojs.job.id": input.jobId ?? "",
    "gatojs.job.attempt": input.attempt,
    ...(input.organizationId === null
      ? {}
      : { "gatojs.organization.id": input.organizationId }),
  };
}

export function runInJobSpan(
  tracer: Tracer,
  input: JobSpanInput,
  fn: () => Promise<void>,
): Promise<void> {
  const options = {
    kind: SpanKind.CONSUMER,
    attributes: spanAttributes(input),
  };
  return tracer.startActiveSpan(
    `job ${input.job}`,
    options,
    parentContext(input.trace),
    async (span) => {
      try {
        await fn();
      } catch (error) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}
