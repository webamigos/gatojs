// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { getCollector } from "../instance";
import { createDevtoolsSpanProcessor } from "../telemetry";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

function setup() {
  const collector = getCollector();
  const sessionId = collector.openSession();
  const otherSessionId = collector.openSession();
  const provider = new BasicTracerProvider({
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
  });
  return {
    collector,
    sessionId,
    otherSessionId,
    tracer: provider.getTracer("t"),
  };
}

function browserRequestEntries(sessionId: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: false })
    .entries.filter((entry) => entry.kind === "request");
}

function loopbackRequestEntries(sessionId: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === "request");
}

describe("span processor request attribution", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeDevtoolsSink();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  });

  it("stores a request entry for the session its request id is bound to", async () => {
    const { collector, sessionId, tracer } = setup();
    const root = tracer.startSpan("GET /pl/dashboard", {
      attributes: { "http.status_code": 200 },
    });
    collector.bindRequest(root.spanContext().traceId, sessionId);

    root.end();
    await collector.settled();

    const entries = browserRequestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      session: sessionId,
      requestId: root.spanContext().traceId,
      kind: "request",
      data: { method: "GET", path: "/pl/dashboard", status: 200 },
    });
  });

  it("does not show a bound request entry to another browser session", async () => {
    const { collector, sessionId, otherSessionId, tracer } = setup();
    const root = tracer.startSpan("GET /pl/dashboard");
    collector.bindRequest(root.spanContext().traceId, sessionId);

    root.end();
    await collector.settled();

    expect(browserRequestEntries(otherSessionId)).toEqual([]);
  });

  it("keeps an unbound request entry unattributed and hidden from a browser session", async () => {
    const { collector, sessionId, tracer } = setup();
    const root = tracer.startSpan("GET /pl/dashboard");

    root.end();
    await collector.settled();

    expect(browserRequestEntries(sessionId)).toEqual([]);
    const loopbackEntries = loopbackRequestEntries(sessionId);
    expect(loopbackEntries).toHaveLength(1);
    expect(loopbackEntries[0].session).toBeNull();
  });

  it("keeps an entry unattributed when only another request id is bound", async () => {
    const { collector, sessionId, tracer } = setup();
    collector.bindRequest("0".repeat(32), sessionId);
    const root = tracer.startSpan("GET /pl/dashboard");

    root.end();
    await collector.settled();

    expect(browserRequestEntries(sessionId)).toEqual([]);
    expect(loopbackRequestEntries(sessionId)[0].session).toBeNull();
  });
});
