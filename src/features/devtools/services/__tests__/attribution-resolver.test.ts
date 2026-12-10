// @vitest-environment node
import { context, propagation, trace } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

describe("request id resolver across module copies", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    trace.disable();
    context.disable();
    propagation.disable();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
    Reflect.deleteProperty(
      globalThis,
      Symbol.for("gatojs.devtools.requestIdResolver"),
    );
  });

  it("a resolver set through one copy of attribution.ts is used by a freshly loaded copy", async () => {
    const first = await import("../attribution");
    first.setRequestIdResolver(() => "fixed-request-id");

    vi.resetModules();
    const second = await import("../attribution");

    expect(second).not.toBe(first);
    expect((await second.attribute()).requestId).toBe("fixed-request-id");
  });

  it("installDevtoolsTelemetry makes a freshly loaded attribution.ts report the active span's trace id", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "local");
    vi.stubEnv("GATO_DEVTOOLS", undefined);
    const { installDevtoolsTelemetry } = await import("../telemetry");
    await installDevtoolsTelemetry();
    new NodeTracerProvider().register();

    vi.resetModules();
    const fresh = await import("../attribution");
    const seen = await trace
      .getTracer("t")
      .startActiveSpan("GET /x", async (span) => {
        const attribution = await fresh.attribute();
        span.end();
        return {
          actual: attribution.requestId,
          expected: span.spanContext().traceId,
        };
      });

    expect(seen.actual).toBe(seen.expected);
    expect(seen.actual).toMatch(/^[0-9a-f]{32}$/);
  });

  it("setRequestIdResolver stores the resolver on globalThis under Symbol.for gatojs.devtools.requestIdResolver", async () => {
    const { setRequestIdResolver } = await import("../attribution");
    const resolver = () => "stored-request-id";

    setRequestIdResolver(resolver);

    expect(
      Reflect.get(globalThis, Symbol.for("gatojs.devtools.requestIdResolver")),
    ).toBe(resolver);
  });

  it("a fresh copy reports a null request id when no resolver was ever set", async () => {
    const fresh = await import("../attribution");

    expect((await fresh.attribute()).requestId).toBeNull();
  });
});
