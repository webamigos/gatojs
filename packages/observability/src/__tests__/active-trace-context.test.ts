import {
  context,
  createTraceState,
  INVALID_SPAN_CONTEXT,
  propagation,
  trace,
  TraceFlags,
  type SpanContext,
  type TextMapPropagator,
} from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { activeTraceContext } from "../index";

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const SPAN_ID = "b7ad6b7169203331";

let tracerProvider: BasicTracerProvider;

function inSpanContext<T>(spanContext: SpanContext, fn: () => T): T {
  return context.with(trace.setSpanContext(context.active(), spanContext), fn);
}

const bogusPropagator: TextMapPropagator = {
  inject: (_context, carrier, setter) => {
    setter.set(carrier, "traceparent", "bogus");
    setter.set(carrier, "tracestate", "bogus=1");
  },
  extract: (activeContext) => activeContext,
  fields: () => ["traceparent", "tracestate"],
};

beforeEach(() => {
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  tracerProvider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(new InMemorySpanExporter())],
  });
  trace.setGlobalTracerProvider(tracerProvider);
});

afterEach(async () => {
  trace.disable();
  context.disable();
  propagation.disable();
  await tracerProvider.shutdown();
});

describe("activeTraceContext", () => {
  it("bez aktywnego spanu zwraca null", () => {
    expect(activeTraceContext()).toBeNull();
  });

  it("bez zarejestrowanego menedżera kontekstu zwraca null", () => {
    context.disable();

    expect(activeTraceContext()).toBeNull();
  });

  it("wewnątrz spanu tracera zwraca traceparent 00-<traceId>-<spanId>-01 tego spanu bez klucza tracestate", () => {
    const tracer = trace.getTracer("jobs-test");

    const { result, traceId, spanId } = tracer.startActiveSpan(
      "request",
      (span) => {
        const captured = activeTraceContext();
        span.end();
        return {
          result: captured,
          traceId: span.spanContext().traceId,
          spanId: span.spanContext().spanId,
        };
      },
    );

    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(result).toStrictEqual({
      traceparent: `00-${traceId}-${spanId}-01`,
    });
  });

  it("span z próbkowaniem i bez trace state daje dokładny traceparent i brak klucza tracestate", () => {
    const result = inSpanContext(
      { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.SAMPLED },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    });
    expect(result !== null && "tracestate" in result).toBe(false);
  });

  it("span bez próbkowania ma flagi 00", () => {
    const result = inSpanContext(
      { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.NONE },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00",
    });
  });

  it("span z trace state a=1 zwraca tracestate a=1", () => {
    const result = inSpanContext(
      {
        traceId: TRACE_ID,
        spanId: SPAN_ID,
        traceFlags: TraceFlags.SAMPLED,
        traceState: createTraceState("a=1"),
      },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
      tracestate: "a=1",
    });
  });

  it("trace state z dwoma wpisami jest serializowany w kolejności W3C", () => {
    const result = inSpanContext(
      {
        traceId: TRACE_ID,
        spanId: SPAN_ID,
        traceFlags: TraceFlags.SAMPLED,
        traceState: createTraceState("a=1,b=2"),
      },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
      tracestate: "a=1,b=2",
    });
  });

  it("pusty trace state nie daje klucza tracestate", () => {
    const result = inSpanContext(
      {
        traceId: TRACE_ID,
        spanId: SPAN_ID,
        traceFlags: TraceFlags.SAMPLED,
        traceState: createTraceState(""),
      },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    });
  });

  it("nieprawidłowy kontekst spanu (same zera) zwraca null", () => {
    expect(
      inSpanContext(INVALID_SPAN_CONTEXT, () => activeTraceContext()),
    ).toBe(null);
  });

  it("traceId spoza formatu hex zwraca null", () => {
    expect(
      inSpanContext(
        {
          traceId: "not-a-trace-id",
          spanId: SPAN_ID,
          traceFlags: TraceFlags.SAMPLED,
        },
        () => activeTraceContext(),
      ),
    ).toBeNull();
  });

  it("zerowy spanId przy poprawnym traceId zwraca null", () => {
    expect(
      inSpanContext(
        {
          traceId: TRACE_ID,
          spanId: "0000000000000000",
          traceFlags: TraceFlags.SAMPLED,
        },
        () => activeTraceContext(),
      ),
    ).toBeNull();
  });

  it("zarejestrowany propagator wstrzykujący inne wartości nie zmienia wyniku", () => {
    propagation.setGlobalPropagator(bogusPropagator);

    const result = inSpanContext(
      {
        traceId: TRACE_ID,
        spanId: SPAN_ID,
        traceFlags: TraceFlags.SAMPLED,
        traceState: createTraceState("a=1"),
      },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
      tracestate: "a=1",
    });
  });

  it("z zarejestrowanym propagatorem W3C wynik jest ten sam co bez niego", () => {
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());

    const result = inSpanContext(
      { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.SAMPLED },
      () => activeTraceContext(),
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    });
  });

  it("kontekst spanu przeżywa await wewnątrz spanu", async () => {
    const result = await inSpanContext(
      { traceId: TRACE_ID, spanId: SPAN_ID, traceFlags: TraceFlags.SAMPLED },
      async () => {
        await Promise.resolve();
        return activeTraceContext();
      },
    );

    expect(result).toStrictEqual({
      traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01",
    });
  });
});
