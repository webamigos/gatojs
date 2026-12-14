// @vitest-environment node
import { ROOT_CONTEXT, trace } from "@opentelemetry/api";
import { SeverityNumber, logs } from "@opentelemetry/api-logs";
import { LoggerProvider } from "@opentelemetry/sdk-logs";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { createLogger } from "@gatojs/observability";
import { fc, test as fcTest } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { ensureSinkInstalled, getCollector } from "../instance";
import {
  createDevtoolsLogProcessor,
  createDevtoolsSpanProcessor,
  installDevtoolsTelemetry,
  spanToRequestEntry,
} from "../telemetry";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const TRACE_ID = "abc49025d3c04a1f8a1c5c1d3a9f0e11";

function rootSummary(overrides: Record<string, unknown> = {}) {
  return {
    name: "GET /api/spike/log",
    traceId: TRACE_ID,
    parentSpanId: null,
    attributes: {
      "next.route": "/api/spike/log",
      "http.status_code": 200,
    },
    durationMs: 4,
    childNames: [] as string[],
    ...overrides,
  };
}

describe("spanToRequestEntry", () => {
  it("turns a route handler root span into a route-handler request entry", () => {
    expect(spanToRequestEntry(rootSummary())).toEqual({
      requestId: TRACE_ID,
      durationMs: 4,
      data: {
        method: "GET",
        path: "/api/spike/log",
        route: "/api/spike/log",
        status: 200,
        type: "route-handler",
        actionId: null,
      },
    });
  });

  it("takes the route of a page from its render route child span", () => {
    const entry = spanToRequestEntry(
      rootSummary({
        name: "GET /pl/dashboard",
        attributes: { "http.status_code": 200 },
        childNames: ["render route (app) /[locale]/dashboard"],
      }),
    );

    expect(entry?.data).toEqual({
      method: "GET",
      path: "/pl/dashboard",
      route: "/[locale]/dashboard",
      status: 200,
      type: "page",
      actionId: null,
    });
  });

  it("marks a POST root span with a next-action id as an action", () => {
    const entry = spanToRequestEntry(
      rootSummary({
        name: "POST /pl/dashboard",
        attributes: { "next-action": "4003abc", "http.status_code": 200 },
      }),
    );

    expect(entry?.data).toMatchObject({
      method: "POST",
      path: "/pl/dashboard",
      type: "action",
      actionId: "4003abc",
      status: 200,
    });
  });

  it("gives a null status when the span has no status code", () => {
    const entry = spanToRequestEntry(rootSummary({ attributes: {} }));

    expect(entry?.data.status).toBeNull();
  });

  it("returns null for a child span", () => {
    expect(
      spanToRequestEntry(
        rootSummary({
          name: "render route (app) /[locale]/dashboard",
          parentSpanId: "00f067aa0ba902b7",
        }),
      ),
    ).toBeNull();
  });

  it("takes nothing from headers or cookies on the span", () => {
    const entry = spanToRequestEntry(
      rootSummary({
        attributes: {
          "next.route": "/api/spike/log",
          "http.status_code": 200,
          "http.request.header.cookie": "gato_devtools=SECRET_COOKIE",
          "http.request.header.authorization": "Bearer SECRET_TOKEN",
        },
      }),
    );

    expect(JSON.stringify(entry)).not.toContain("SECRET");
  });

  fcTest.prop([
    fc.stringMatching(/^[0-9a-f]{16}$/),
    fc.stringMatching(/^[0-9a-f]{32}$/),
  ])("never makes an entry from a span with a parent", (parent, traceId) => {
    expect(
      spanToRequestEntry(rootSummary({ parentSpanId: parent, traceId })),
    ).toBeNull();
  });

  fcTest.prop([fc.stringMatching(/^[0-9a-f]{32}$/)])(
    "uses the trace id as the request id of a root span",
    (traceId) => {
      expect(spanToRequestEntry(rootSummary({ traceId }))?.requestId).toBe(
        traceId,
      );
    },
  );
});

function requestEntries(sessionId: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === "request");
}

function logEntries(sessionId: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === "log");
}

describe("createDevtoolsSpanProcessor", () => {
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

  it("records one request entry for an ended root span", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer
      .startSpan("GET /api/spike/log", {
        attributes: { "next.route": "/api/spike/log", "http.status_code": 200 },
      })
      .end();
    await collector.settled();

    const entries = requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].data).toEqual({
      method: "GET",
      path: "/api/spike/log",
      route: "/api/spike/log",
      status: 200,
      type: "route-handler",
      actionId: null,
    });
    expect(entries[0].requestId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("makes one page entry from a root span and its render route child, not two", async () => {
    const { collector, sessionId, tracer } = setup();

    const root = tracer.startSpan("GET /pl/dashboard", {
      attributes: { "http.status_code": 200 },
    });
    const child = tracer.startSpan(
      "render route (app) /[locale]/dashboard",
      {},
      trace.setSpan(ROOT_CONTEXT, root),
    );
    child.end();
    root.end();
    await collector.settled();

    const entries = requestEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].data).toMatchObject({
      path: "/pl/dashboard",
      route: "/[locale]/dashboard",
      type: "page",
    });
    expect(entries[0].requestId).toBe(root.spanContext().traceId);
  });

  it("records no entry for a child span whose root never ends", async () => {
    const { collector, sessionId, tracer } = setup();

    const root = tracer.startSpan("GET /pl/dashboard");
    tracer
      .startSpan(
        "render route (app) /[locale]/dashboard",
        {},
        trace.setSpan(ROOT_CONTEXT, root),
      )
      .end();
    await collector.settled();

    expect(requestEntries(sessionId)).toEqual([]);
  });

  it("records a page render and the action it invoked as two entries with two request ids", async () => {
    const { collector, sessionId, tracer } = setup();

    const page = tracer.startSpan("GET /pl/dashboard", {
      attributes: { "http.status_code": 200 },
    });
    tracer
      .startSpan(
        "render route (app) /[locale]/dashboard",
        {},
        trace.setSpan(ROOT_CONTEXT, page),
      )
      .end();
    page.end();
    tracer
      .startSpan("POST /pl/dashboard", {
        attributes: { "next-action": "4003abc", "http.status_code": 200 },
      })
      .end();
    await collector.settled();

    const entries = requestEntries(sessionId);
    expect(
      entries.map((entry) => (entry.data as { type: string }).type),
    ).toEqual(["page", "action"]);
    expect(new Set(entries.map((entry) => entry.requestId)).size).toBe(2);
  });

  it("records nothing while no session exists, even after one opens later", async () => {
    const collector = getCollector();
    const heard = vi.fn();
    collector.subscribe(heard);
    const tracer = new BasicTracerProvider({
      spanProcessors: [createDevtoolsSpanProcessor(collector)],
    }).getTracer("t");

    tracer.startSpan("GET /api/spike/log").end();
    await collector.settled();
    const sessionId = collector.openSession();

    expect(heard).not.toHaveBeenCalled();
    expect(requestEntries(sessionId)).toEqual([]);
  });

  it("stores no header or cookie value from the span", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer
      .startSpan("GET /api/spike/log", {
        attributes: {
          "http.status_code": 200,
          "http.request.header.cookie": "gato_devtools=SECRET_COOKIE",
        },
      })
      .end();
    await collector.settled();

    expect(JSON.stringify(requestEntries(sessionId))).not.toContain(
      "SECRET_COOKIE",
    );
  });
});

describe("createDevtoolsSpanProcessor details", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    removeDevtoolsSink();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  });

  function setup() {
    const collector = getCollector();
    const sessionId = collector.openSession();
    const processor = createDevtoolsSpanProcessor(collector);
    const provider = new BasicTracerProvider({ spanProcessors: [processor] });
    return { collector, sessionId, processor, tracer: provider.getTracer("t") };
  }

  function startRoot(tracer: ReturnType<typeof setup>["tracer"], name: string) {
    return tracer.startSpan(name, { root: true });
  }

  function endChild(
    tracer: ReturnType<typeof setup>["tracer"],
    root: ReturnType<typeof startRoot>,
  ) {
    tracer
      .startSpan(
        "render route (app) /[locale]/dashboard",
        {},
        trace.setSpan(ROOT_CONTEXT, root),
      )
      .end();
  }

  it("records the 4 ms duration of a root span", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET /api/spike/log", { startTime: 1000 }).end(1004);
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.durationMs)).toEqual([
      4,
    ]);
  });

  it("records the 2.5 s duration of a root span measured as an hrtime pair", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer
      .startSpan("GET /api/spike/log", { startTime: [1000, 0] })
      .end([1002, 500_000_000]);
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.durationMs)).toEqual([
      2500,
    ]);
  });

  it("ignores a non-render child span when deriving route and type", async () => {
    const { collector, sessionId, tracer } = setup();

    const root = startRoot(tracer, "GET /pl/dashboard");
    tracer
      .startSpan("prisma:query", {}, trace.setSpan(ROOT_CONTEXT, root))
      .end();
    root.end();
    const rendered = startRoot(tracer, "GET /pl/home");
    tracer
      .startSpan("prisma:query", {}, trace.setSpan(ROOT_CONTEXT, rendered))
      .end();
    endChild(tracer, rendered);
    rendered.end();
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.data)).toMatchObject([
      { path: "/pl/dashboard", route: null, type: "other" },
      { path: "/pl/home", route: "/[locale]/dashboard", type: "page" },
    ]);
  });

  it("takes the route of the first render route child when there are two", async () => {
    const { collector, sessionId, tracer } = setup();

    const root = startRoot(tracer, "GET /pl/dashboard");
    for (const name of [
      "render route (app) /[locale]/first",
      "render route (app) /[locale]/second",
    ]) {
      tracer.startSpan(name, {}, trace.setSpan(ROOT_CONTEXT, root)).end();
    }
    root.end();
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.data)).toMatchObject([
      { route: "/[locale]/first", type: "page" },
    ]);
  });

  it("records a root span without a route or render child as type other", async () => {
    const { collector, sessionId, tracer } = setup();

    tracer.startSpan("GET /pl/other").end();
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.data)).toEqual([
      {
        method: "GET",
        path: "/pl/other",
        route: null,
        status: null,
        type: "other",
        actionId: null,
      },
    ]);
  });

  it("splits a root span name without a space into the whole name as method and an empty path", () => {
    expect(
      spanToRequestEntry(rootSummary({ name: "GET", attributes: {} }))?.data,
    ).toEqual({
      method: "GET",
      path: "",
      route: null,
      status: null,
      type: "other",
      actionId: null,
    });
  });

  it("redacts a secret env value that appears in the request data", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "zq9-secret-value-0123456789abcdef");
    const { collector, sessionId, tracer } = setup();

    tracer
      .startSpan("GET /api/zq9-secret-value-0123456789abcdef", {
        attributes: { "next.route": "/api/zq9-secret-value-0123456789abcdef" },
      })
      .end();
    await collector.settled();

    const serialized = JSON.stringify(requestEntries(sessionId));
    expect(serialized).not.toContain("zq9-secret-value");
    expect(serialized).toContain("/api/[REDACTED:BETTER_AUTH_SECRET]");
  });

  it("keeps the child names of 200 traces in flight, evicts the oldest at 201", async () => {
    const { collector, sessionId, tracer } = setup();
    const roots = Array.from({ length: 200 }, (_unused, index) =>
      startRoot(tracer, `GET /p${index}`),
    );
    for (const root of roots) {
      endChild(tracer, root);
    }
    roots[0].end();
    await collector.settled();
    const atCap = requestEntries(sessionId).map((entry) => entry.data);

    const extra = startRoot(tracer, "GET /p200");
    endChild(tracer, extra);
    roots[1].end();
    await collector.settled();
    const afterCap = requestEntries(sessionId).map((entry) => entry.data);

    expect(atCap).toMatchObject([{ path: "/p0", type: "page" }]);
    expect(afterCap).toMatchObject([
      { path: "/p0", type: "page" },
      { path: "/p1", type: "page" },
    ]);
  });

  it("evicts the oldest trace's child names once 201 traces are in flight", async () => {
    const { collector, sessionId, tracer } = setup();
    const roots = Array.from({ length: 201 }, (_unused, index) =>
      startRoot(tracer, `GET /p${index}`),
    );
    for (const root of roots) {
      endChild(tracer, root);
    }
    roots[0].end();
    roots[1].end();
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.data)).toMatchObject([
      { path: "/p0", type: "other", route: null },
      { path: "/p1", type: "page", route: "/[locale]/dashboard" },
    ]);
  });

  it("deletes the child names of a finished trace so they do not count towards the cap", async () => {
    const { collector, sessionId, tracer } = setup();
    const roots = Array.from({ length: 200 }, (_unused, index) =>
      startRoot(tracer, `GET /p${index}`),
    );
    for (const root of roots) {
      endChild(tracer, root);
    }
    roots[199].end();
    const extra = startRoot(tracer, "GET /p200");
    endChild(tracer, extra);
    roots[0].end();
    await collector.settled();

    expect(requestEntries(sessionId).map((entry) => entry.data)).toMatchObject([
      { path: "/p199", type: "page" },
      { path: "/p0", type: "page" },
    ]);
  });

  it("resolves forceFlush and shutdown of the span processor", async () => {
    const { processor } = setup();

    await expect(processor.forceFlush()).resolves.toBeUndefined();
    await expect(processor.shutdown()).resolves.toBeUndefined();
  });
});

describe("createDevtoolsLogProcessor", () => {
  beforeEach(() => {
    vi.stubEnv("LOG_LEVEL", "debug");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    logs.disable();
    removeDevtoolsSink();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  });

  function setup() {
    const collector = getCollector();
    const sessionId = collector.openSession();
    ensureSinkInstalled();
    logs.setGlobalLoggerProvider(
      new LoggerProvider({
        processors: [createDevtoolsLogProcessor()],
      }),
    );
    return { collector, sessionId };
  }

  it("records an error log with its attributes redacted by the sink", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const { collector, sessionId } = setup();

    createLogger("t").error("x", { password: "p" });
    await collector.settled();

    const entries = logEntries(sessionId);
    expect(entries).toHaveLength(1);
    expect(entries[0].data).toEqual({
      level: "error",
      message: "x",
      attributes: { password: "[REDACTED]" },
    });
    expect(JSON.stringify(entries)).not.toContain('"password":"p"');
  });

  it.each([
    ["debug", "debug"],
    ["info", "info"],
    ["warn", "warn"],
    ["error", "error"],
  ] as const)("maps the %s severity to the %s level", async (method, level) => {
    vi.stubEnv("NODE_ENV", "test");
    const { collector, sessionId } = setup();

    createLogger("t")[method]("hello", { name: "Ann" });
    await collector.settled();

    expect(logEntries(sessionId).map((entry) => entry.data)).toEqual([
      { level, message: "hello", attributes: { name: "Ann" } },
    ]);
  });

  it("keeps the original attributes object untouched by redaction", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const { collector } = setup();
    const attributes = { password: "p" };

    createLogger("t").error("x", attributes);
    await collector.settled();

    expect(attributes).toEqual({ password: "p" });
  });

  it("records nothing while no session exists", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const collector = getCollector();
    const heard = vi.fn();
    collector.subscribe(heard);
    logs.setGlobalLoggerProvider(
      new LoggerProvider({
        processors: [createDevtoolsLogProcessor()],
      }),
    );

    createLogger("t").error("x", { password: "p" });
    await collector.settled();
    const sessionId = collector.openSession();

    expect(heard).not.toHaveBeenCalled();
    expect(logEntries(sessionId)).toEqual([]);
  });

  it("resolves forceFlush and shutdown of the log processor", async () => {
    const processor = createDevtoolsLogProcessor();

    await expect(processor.forceFlush()).resolves.toBeUndefined();
    await expect(processor.shutdown()).resolves.toBeUndefined();
  });

  it("accepts the severity number of an emitted record directly", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const { collector, sessionId } = setup();

    logs
      .getLogger("raw")
      .emit({ severityNumber: SeverityNumber.WARN, body: "raw warn" });
    await collector.settled();

    expect(logEntries(sessionId).map((entry) => entry.data)).toMatchObject([
      { level: "warn", message: "raw warn" },
    ]);
  });
});

describe("installDevtoolsTelemetry", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns no processors when the console is disabled in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TARGET_ENV", "e2e");
    vi.stubEnv("GATO_DEVTOOLS", "true");

    expect(await installDevtoolsTelemetry()).toEqual({
      spanProcessors: [],
      logProcessors: [],
    });
  });

  it("returns no processors for TARGET_ENV=ci in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "ci");
    vi.stubEnv("GATO_DEVTOOLS", undefined);

    expect(await installDevtoolsTelemetry()).toEqual({
      spanProcessors: [],
      logProcessors: [],
    });
  });

  it("returns no processors when GATO_DEVTOOLS is false", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "local");
    vi.stubEnv("GATO_DEVTOOLS", "false");

    expect(await installDevtoolsTelemetry()).toEqual({
      spanProcessors: [],
      logProcessors: [],
    });
  });

  it("returns one span processor and one log processor in local development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "local");
    vi.stubEnv("GATO_DEVTOOLS", undefined);

    const installed = await installDevtoolsTelemetry();

    expect(installed.spanProcessors).toHaveLength(1);
    expect(installed.logProcessors).toHaveLength(1);
  });
});
