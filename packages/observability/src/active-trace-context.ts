import { context, isSpanContextValid, trace } from "@opentelemetry/api";

export interface TraceCarrier {
  traceparent: string;
  tracestate?: string;
}

const TRACEPARENT_VERSION = "00";

export function activeTraceContext(): TraceCarrier | null {
  const spanContext = trace.getSpanContext(context.active());
  if (spanContext === undefined || !isSpanContextValid(spanContext)) {
    return null;
  }
  const flags = spanContext.traceFlags.toString(16).padStart(2, "0");
  const traceparent = `${TRACEPARENT_VERSION}-${spanContext.traceId}-${spanContext.spanId}-${flags}`;
  const tracestate = spanContext.traceState?.serialize();
  return tracestate ? { traceparent, tracestate } : { traceparent };
}
