// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { getCollector } from "../instance";
import { createDevtoolsSpanProcessor, spanToRequestEntry } from "../telemetry";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const TRACE_ID = "abc49025d3c04a1f8a1c5c1d3a9f0e11";

function root(name: string, attributes: Record<string, unknown> = {}) {
  return {
    name,
    traceId: TRACE_ID,
    parentSpanId: null,
    attributes,
    durationMs: 4,
    childNames: [] as string[],
  };
}

describe("request path of a root span", () => {
  it("takes the path from url.path when the span name is only a method", () => {
    const entry = spanToRequestEntry(
      root("GET", { "url.path": "/pl/dashboard" }),
    );

    expect(entry?.data).toMatchObject({ method: "GET", path: "/pl/dashboard" });
  });

  it("takes the path from http.target and strips its query string", () => {
    const entry = spanToRequestEntry(
      root("GET", { "http.target": "/pl/dashboard?tab=1&x=2" }),
    );

    expect(entry?.data).toMatchObject({ method: "GET", path: "/pl/dashboard" });
  });

  it("takes the path from next.route when nothing else names it", () => {
    const entry = spanToRequestEntry(
      root("GET", { "next.route": "/[locale]/dashboard" }),
    );

    expect(entry?.data).toMatchObject({
      method: "GET",
      path: "/[locale]/dashboard",
    });
  });

  it("prefers url.path over http.target and next.route", () => {
    const entry = spanToRequestEntry(
      root("GET", {
        "url.path": "/from-url-path",
        "http.target": "/from-target",
        "next.route": "/from-route",
      }),
    );

    expect(entry?.data).toMatchObject({ path: "/from-url-path" });
  });

  it("prefers http.target over next.route", () => {
    const entry = spanToRequestEntry(
      root("GET", {
        "http.target": "/from-target?a=1",
        "next.route": "/from-route",
      }),
    );

    expect(entry?.data).toMatchObject({ path: "/from-target" });
  });

  it("keeps a path that is already in the span name", () => {
    const entry = spanToRequestEntry(root("GET /pl/dashboard"));

    expect(entry?.data).toMatchObject({ method: "GET", path: "/pl/dashboard" });
  });

  it("maps an RSC request to method GET with type rsc and the attribute path", () => {
    const entry = spanToRequestEntry(
      root("RSC GET", { "url.path": "/pl/dashboard", "http.status_code": 200 }),
    );

    expect(entry?.data).toEqual({
      method: "GET",
      path: "/pl/dashboard",
      route: null,
      status: 200,
      type: "rsc",
      actionId: null,
    });
  });

  it("maps an RSC span named with its path to method GET", () => {
    const entry = spanToRequestEntry(root("RSC GET /pl/dashboard"));

    expect(entry?.data).toMatchObject({
      method: "GET",
      path: "/pl/dashboard",
      type: "rsc",
    });
  });

  it("keeps the action id and POST for a server action named only by method", () => {
    const entry = spanToRequestEntry(
      root("POST", {
        "url.path": "/pl/dashboard",
        "next-action": "4003abc",
        "http.status_code": 200,
      }),
    );

    expect(entry?.data).toMatchObject({
      method: "POST",
      path: "/pl/dashboard",
      type: "action",
      actionId: "4003abc",
    });
  });
});

describe("console traffic is not recorded", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "test");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    removeDevtoolsSink();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  });

  function setup() {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const provider = new BasicTracerProvider({
      spanProcessors: [createDevtoolsSpanProcessor(collector)],
    });
    return { collector, sessionId, tracer: provider.getTracer("t") };
  }

  function recordedPaths(sessionId: string): unknown[] {
    return getCollector()
      .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
      .entries.filter((entry) => entry.kind === "request")
      .map((entry) => (entry.data as { path: string }).path);
  }

  it.each([
    ["GET /api/gato/devtools", {}],
    ["GET", { "url.path": "/api/gato/devtools" }],
    ["GET /api/gato/devtools/stream", {}],
    ["GET /api/gato/devtools/entries?since=3", {}],
    ["GET", { "url.path": "/api/gato/devtools/snapshot" }],
    ["GET", { "http.target": "/api/gato/devtools/entries?since=0" }],
  ])("skips %s", async (name, attributes) => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan(name, { attributes }).end();
    await collector.settled();

    expect(recordedPaths(sessionId)).toEqual([]);
  });

  it("still records another API request and an app page", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET /api/gato/devtoolsx").end();
    tracer.startSpan("GET /api/gato/devtools-x").end();
    tracer.startSpan("GET /pl/dashboard").end();
    tracer
      .startSpan("GET", { attributes: { "url.path": "/api/health" } })
      .end();
    await collector.settled();

    expect(recordedPaths(sessionId).sort()).toEqual([
      "/api/gato/devtools-x",
      "/api/gato/devtoolsx",
      "/api/health",
      "/pl/dashboard",
    ]);
  });
});
