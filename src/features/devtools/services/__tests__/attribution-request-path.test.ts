// @vitest-environment node
import { ROOT_CONTEXT, trace, type Tracer } from "@opentelemetry/api";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const RESOLVER_KEY = Symbol.for("gatojs.devtools.requestIdResolver");
const MAX_TRACKED_REQUESTS = 200;

async function setup() {
  const { attribute, setRequestIdResolver } = await import("../attribution");
  const { createDevtoolsSpanProcessor } = await import("../telemetry");
  const { getCollector } = await import("../instance");
  const collector = getCollector();
  collector.openSession();
  const provider = new BasicTracerProvider({
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
  });
  return {
    attribute,
    useRequest: (traceId: string | null) => setRequestIdResolver(() => traceId),
    tracer: provider.getTracer("t"),
  };
}

function startRoot(
  tracer: Tracer,
  name: string,
  attributes: Record<string, string> = {},
) {
  const span = tracer.startSpan(name, { attributes });
  return { span, traceId: span.spanContext().traceId };
}

beforeEach(() => {
  vi.resetModules();
  headersMock.mockReset();
  headersMock.mockResolvedValue(
    new Headers({
      "next-url": "/en/account",
      referer: "http://localhost:3000/en/previous",
    }),
  );
});

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
  Reflect.deleteProperty(globalThis, RESOLVER_KEY);
});

describe("page of a server entry", () => {
  it("is the path of the request whose root span started, not next-url", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const { traceId } = startRoot(tracer, "GET /en/dashboard", {
      "http.target": "/en/dashboard?x=1",
    });
    useRequest(traceId);

    expect((await attribute()).page).toBe("/en/dashboard");
  });

  it("is the url.path of the root span when there is no http.target", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const { traceId } = startRoot(tracer, "GET /en/settings", {
      "url.path": "/en/settings",
    });
    useRequest(traceId);

    expect((await attribute()).page).toBe("/en/settings");
  });

  it("is the next.route of the root span when it has no path attribute", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const { traceId } = startRoot(tracer, "GET", {
      "next.route": "/[locale]/billing",
    });
    useRequest(traceId);

    expect((await attribute()).page).toBe("/[locale]/billing");
  });

  it("is null when no root span started for the request", async () => {
    const { attribute, useRequest, tracer } = await setup();
    startRoot(tracer, "GET /en/dashboard", {
      "http.target": "/en/dashboard",
    });
    useRequest("f".repeat(32));

    expect((await attribute()).page).toBeNull();
  });

  it("is null when there is no request id", async () => {
    const { attribute, useRequest, tracer } = await setup();
    startRoot(tracer, "GET /en/dashboard", {
      "http.target": "/en/dashboard",
    });
    useRequest(null);

    expect((await attribute()).page).toBeNull();
  });

  it("is not taken from a child span of the request", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const { span, traceId } = startRoot(tracer, "GET /en/dashboard", {
      "http.target": "/en/dashboard",
    });
    tracer.startSpan(
      "render route (app) /[locale]/other",
      { attributes: { "http.target": "/en/other" } },
      trace.setSpan(ROOT_CONTEXT, span),
    );
    useRequest(traceId);

    expect((await attribute()).page).toBe("/en/dashboard");
  });

  it("is forgotten once the root span ends", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const { span, traceId } = startRoot(tracer, "GET /en/dashboard", {
      "http.target": "/en/dashboard",
    });
    useRequest(traceId);
    expect((await attribute()).page).toBe("/en/dashboard");

    span.end();

    expect((await attribute()).page).toBeNull();
  });

  it("keeps two requests in flight apart", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const first = startRoot(tracer, "GET /en/one", {
      "http.target": "/en/one",
    });
    const second = startRoot(tracer, "GET /en/two", {
      "http.target": "/en/two",
    });

    useRequest(first.traceId);
    expect((await attribute()).page).toBe("/en/one");
    useRequest(second.traceId);
    expect((await attribute()).page).toBe("/en/two");
  });

  it("remembers at most 200 requests in flight and drops the oldest", async () => {
    const { attribute, useRequest, tracer } = await setup();
    const requests = Array.from(
      { length: MAX_TRACKED_REQUESTS },
      (_unused, index) =>
        startRoot(tracer, `GET /p${index}`, { "http.target": `/p${index}` }),
    );

    useRequest(requests[0].traceId);
    expect((await attribute()).page).toBe("/p0");

    const extra = startRoot(tracer, "GET /p200", { "http.target": "/p200" });

    useRequest(requests[0].traceId);
    expect((await attribute()).page).toBeNull();
    useRequest(requests[1].traceId);
    expect((await attribute()).page).toBe("/p1");
    useRequest(extra.traceId);
    expect((await attribute()).page).toBe("/p200");
  });
});
