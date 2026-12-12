// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { setRequestIdResolver } from "../attribution";
import { ensureSinkInstalled, getCollector } from "../instance";
import { createDevtoolsSpanProcessor } from "../telemetry";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const RESOLVER_KEY = Symbol.for("gatojs.devtools.requestIdResolver");
const PAGES_KEY = Symbol.for("gatojs.devtools.requestPages");

function setup() {
  const collector = getCollector();
  const sessionId = collector.openSession();
  const provider = new BasicTracerProvider({
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
  });
  return { collector, sessionId, tracer: provider.getTracer("t") };
}

function entriesOfKind(sessionId: string, kind: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === kind);
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  headersMock.mockReset();
  headersMock.mockRejectedValue(new Error("outside a request scope"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  Reflect.deleteProperty(globalThis, RESOLVER_KEY);
  Reflect.deleteProperty(globalThis, PAGES_KEY);
});

describe("page of a request entry", () => {
  it("is the url.path of the finished root span", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET", { attributes: { "url.path": "/en/users" } }).end();
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "request");
    expect(entry.page).toBe("/en/users");
  });

  it("comes from the span name when no attribute carries a path", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET /en/users", { attributes: {} }).end();
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "request");
    expect(entry.page).toBe("/en/users");
  });

  it("comes from attributes set after the span started", async () => {
    const { collector, sessionId, tracer } = setup();
    const root = tracer.startSpan("GET", { attributes: {} });

    root.setAttribute("http.target", "/en/billing?tab=2");
    root.end();
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "request");
    expect(entry.page).toBe("/en/billing");
  });

  it("is null when neither the attributes nor the name give a path", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET", { attributes: {} }).end();
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "request");
    expect(entry.page).toBeNull();
  });

  it("keeps each request's own page when two requests finish", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET /en/users", { attributes: {} }).end();
    tracer.startSpan("GET /en/dashboard", { attributes: {} }).end();
    await collector.settled();

    expect(
      entriesOfKind(sessionId, "request").map((entry) => entry.page),
    ).toEqual(["/en/users", "/en/dashboard"]);
  });
});

describe("page of a sink entry recorded during a request", () => {
  it("is taken from the span name when the root span had no path attributes at start", async () => {
    const { collector, sessionId, tracer } = setup();
    ensureSinkInstalled();
    const root = tracer.startSpan("GET /en/users", { attributes: {} });
    setRequestIdResolver(() => root.spanContext().traceId);
    collector.bindRequest(root.spanContext().traceId, sessionId);

    devtoolsProbe.record("command", () => ({ name: "users.list" }));
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "command");
    expect(entry.page).toBe("/en/users");
    expect(entry.requestId).toBe(root.spanContext().traceId);
  });
});

describe("page of a request entry containing a secret", () => {
  it("redacts a secret env value that appears in the url.path", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "zq9-secret-value-0123456789abcdef");
    const { collector, sessionId, tracer } = setup();

    tracer
      .startSpan("GET", {
        attributes: {
          "url.path": "/en/reports/zq9-secret-value-0123456789abcdef",
        },
      })
      .end();
    await collector.settled();

    const [entry] = entriesOfKind(sessionId, "request");
    expect(entry.page).toBe("/en/reports/[REDACTED:BETTER_AUTH_SECRET]");
  });
});
