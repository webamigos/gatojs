import { activeTraceContext, type TraceCarrier } from "@gatojs/observability";

const TRACEPARENT_PATTERN = /^[0-9a-f]{2}-([0-9a-f]{32})-/;

export function traceIdOf(carrier: TraceCarrier | null): string | null {
  if (carrier === null) {
    return null;
  }
  return TRACEPARENT_PATTERN.exec(carrier.traceparent)?.[1] ?? null;
}

export function activeRequestId(): string | null {
  return traceIdOf(activeTraceContext());
}
