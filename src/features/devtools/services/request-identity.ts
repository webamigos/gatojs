import { activeTraceContext, type TraceCarrier } from "@gatojs/observability";

const TRACE_ID_PATTERN = /^[0-9a-f]{32}$/;

export function traceIdOf(carrier: TraceCarrier | null): string | null {
  if (carrier === null) {
    return null;
  }
  const traceId = carrier.traceparent.split("-")[1];
  return traceId !== undefined && TRACE_ID_PATTERN.test(traceId)
    ? traceId
    : null;
}

export function activeRequestId(): string | null {
  return traceIdOf(activeTraceContext());
}
