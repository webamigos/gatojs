// @vitest-environment node
import { context, propagation, trace } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { fc, test as fcTest } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { activeRequestId, traceIdOf } from "../request-identity";

describe("traceIdOf", () => {
  it("returns the second segment of the traceparent", () => {
    expect(
      traceIdOf({
        traceparent: "00-abc49025d3c04a1f8a1c5c1d3a9f0e11-00f067aa0ba902b7-01",
      }),
    ).toBe("abc49025d3c04a1f8a1c5c1d3a9f0e11");
  });

  it("is not the parent span id or the flags", () => {
    expect(
      traceIdOf({
        traceparent: "00-11111111111111111111111111111111-2222222222222222-03",
      }),
    ).not.toBe("2222222222222222");
  });

  it("returns null for a null carrier", () => {
    expect(traceIdOf(null)).toBeNull();
  });

  it.each([
    ["no dashes", "garbage"],
    ["an empty string", ""],
    ["a trace id that is not 32 hex characters", "00-zz-00f067aa0ba902b7-01"],
    ["an empty trace id segment", "00--00f067aa0ba902b7-01"],
  ])("returns null for a malformed traceparent: %s", (_label, traceparent) => {
    expect(traceIdOf({ traceparent })).toBeNull();
  });

  fcTest.prop([
    fc.stringMatching(/^[0-9a-f]{32}$/),
    fc.stringMatching(/^[0-9a-f]{16}$/),
    fc.stringMatching(/^[0-9a-f]{2}$/),
  ])("round-trips any 32-hex trace id", (traceId, spanId, flags) => {
    expect(traceIdOf({ traceparent: `00-${traceId}-${spanId}-${flags}` })).toBe(
      traceId,
    );
  });
});

describe("traceIdOf properties and literals", () => {
  it("returns null for a 33-hex-character trace id", () => {
    expect(
      traceIdOf({
        traceparent: "00-abc49025d3c04a1f8a1c5c1d3a9f0e110-00f067aa0ba902b7-01",
      }),
    ).toBeNull();
  });

  it("returns null for a trace id with a garbage prefix", () => {
    expect(
      traceIdOf({
        traceparent:
          "00-xyzabc49025d3c04a1f8a1c5c1d3a9f0e11-00f067aa0ba902b7-01",
      }),
    ).toBeNull();
  });

  it("returns null for a traceparent with a garbage version prefix", () => {
    expect(
      traceIdOf({
        traceparent: "x00-abc49025d3c04a1f8a1c5c1d3a9f0e11-00f067aa0ba902b7-01",
      }),
    ).toBeNull();
  });

  it("returns null for a trace id with a garbage suffix", () => {
    expect(
      traceIdOf({
        traceparent:
          "00-abc49025d3c04a1f8a1c5c1d3a9f0e11zz-00f067aa0ba902b7-01",
      }),
    ).toBeNull();
  });

  fcTest.prop([
    fc.stringMatching(/^[0-9a-f]{2}$/),
    fc.stringMatching(/^[0-9a-f]{32}$/),
    fc.stringMatching(/^[0-9a-f]{16}-[0-9a-f]{2}$/),
  ])("returns any 32-hex second segment", (version, traceId, rest) => {
    expect(traceIdOf({ traceparent: `${version}-${traceId}-${rest}` })).toBe(
      traceId,
    );
  });

  fcTest.prop([
    fc
      .string()
      .filter(
        (segment) => !segment.includes("-") && !/^[0-9a-f]{32}$/.test(segment),
      ),
  ])("returns null for any other second segment", (segment) => {
    expect(
      traceIdOf({ traceparent: `00-${segment}-00f067aa0ba902b7-01` }),
    ).toBeNull();
  });
});

describe("activeRequestId", () => {
  afterEach(() => {
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("is null when no span is active", () => {
    new NodeTracerProvider().register();

    expect(activeRequestId()).toBeNull();
  });

  it("is the trace id of the active span", () => {
    new NodeTracerProvider().register();

    const seen = trace.getTracer("t").startActiveSpan("GET /x", (span) => {
      const result = {
        expected: span.spanContext().traceId,
        actual: activeRequestId(),
      };
      span.end();
      return result;
    });

    expect(seen.actual).toBe(seen.expected);
    expect(seen.actual).toMatch(/^[0-9a-f]{32}$/);
  });

  it("is null again after the span has ended and its scope is left", () => {
    new NodeTracerProvider().register();
    trace.getTracer("t").startActiveSpan("GET /x", (span) => span.end());

    expect(activeRequestId()).toBeNull();
  });
});
