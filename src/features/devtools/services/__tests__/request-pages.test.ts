// @vitest-environment node
import { ROOT_CONTEXT, trace } from "@opentelemetry/api";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "next-url": "/en/account" }),
}));

const PAGES_KEY = Symbol.for("gatojs.devtools.requestPages");
const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const RESOLVER_KEY = Symbol.for("gatojs.devtools.requestIdResolver");

beforeEach(() => {
  vi.resetModules();
  Reflect.deleteProperty(globalThis, PAGES_KEY);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, PAGES_KEY);
  Reflect.deleteProperty(globalThis, COLLECTOR_KEY);
  Reflect.deleteProperty(globalThis, RESOLVER_KEY);
});

describe("pageOfRootSpan", () => {
  it("prefers url.path over http.target and next.route", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(
      pageOfRootSpan(
        {
          "url.path": "/from-url-path",
          "http.target": "/from-target?x=1",
          "next.route": "/from-route",
        },
        "GET",
      ),
    ).toBe("/from-url-path");
  });

  it("prefers http.target over next.route and strips its query", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(
      pageOfRootSpan(
        {
          "http.target": "/en/dashboard?x=1&y=2",
          "next.route": "/from-route",
        },
        "GET",
      ),
    ).toBe("/en/dashboard");
  });

  it("keeps an http.target without a query as it is", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({ "http.target": "/en/dashboard" }, "GET")).toBe(
      "/en/dashboard",
    );
  });

  it("falls back to next.route", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({ "next.route": "/[locale]/billing" }, "GET")).toBe(
      "/[locale]/billing",
    );
  });

  it("is null when no path attribute exists", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({}, "GET")).toBeNull();
    expect(pageOfRootSpan({ "http.status_code": 200 }, "GET")).toBeNull();
  });

  it("is null when every path attribute is not a string", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(
      pageOfRootSpan(
        {
          "url.path": 5,
          "http.target": { path: "/x" },
          "next.route": ["/y"],
        },
        "GET",
      ),
    ).toBeNull();
  });

  it("skips a non-string attribute and uses the next string one", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(
      pageOfRootSpan(
        { "url.path": 5, "http.target": "/en/dashboard?x=1" },
        "GET",
      ),
    ).toBe("/en/dashboard");
    expect(
      pageOfRootSpan({ "http.target": { a: 1 }, "next.route": "/r" }, "GET"),
    ).toBe("/r");
  });
});

describe("pageOfRootSpan from the span name", () => {
  it("uses url.path before the span name", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({ "url.path": "/en/users" }, "GET /en/other")).toBe(
      "/en/users",
    );
  });

  it("takes the path from a span name of the form METHOD path when no attribute exists", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({}, "GET /en/users")).toBe("/en/users");
    expect(pageOfRootSpan({}, "POST /en/billing/invoices")).toBe(
      "/en/billing/invoices",
    );
  });

  it("drops the query string of a path in the span name", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({}, "GET /en/users?tab=all")).toBe("/en/users");
  });

  it("is null for a span name without a path", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({}, "GET")).toBeNull();
    expect(pageOfRootSpan({}, "GET ")).toBeNull();
    expect(pageOfRootSpan({}, "")).toBeNull();
  });

  it("is null for a span name that is not METHOD followed by a path starting with a slash", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({}, "render route (app) /[locale]/users")).toBeNull();
    expect(pageOfRootSpan({}, "GET users")).toBeNull();
    expect(pageOfRootSpan({}, "GET https://example.com/users")).toBeNull();
    expect(pageOfRootSpan({}, "/en/users")).toBeNull();
  });

  it("uses next.route when the span name carries no path", async () => {
    const { pageOfRootSpan } = await import("../request-pages");

    expect(pageOfRootSpan({ "next.route": "/[locale]/users" }, "GET")).toBe(
      "/[locale]/users",
    );
  });
});

describe("request page store", () => {
  it("returns the remembered page and null for an unknown or null id", async () => {
    const { rememberRequestPage, pageOfRequest } =
      await import("../request-pages");

    rememberRequestPage("req-1", "/en/dashboard");

    expect(pageOfRequest("req-1")).toBe("/en/dashboard");
    expect(pageOfRequest("req-2")).toBeNull();
    expect(pageOfRequest(null)).toBeNull();
  });

  it("a null request id never matches a page recorded under an empty id", async () => {
    const { rememberRequestPage, pageOfRequest } =
      await import("../request-pages");

    rememberRequestPage("", "/x");

    expect(pageOfRequest(null)).toBeNull();
  });

  it("does not store a null page and keeps the mapping of another request", async () => {
    const { rememberRequestPage, pageOfRequest } =
      await import("../request-pages");
    rememberRequestPage("req-1", "/en/dashboard");

    rememberRequestPage("req-2", null);

    expect(pageOfRequest("req-2")).toBeNull();
    expect(pageOfRequest("req-1")).toBe("/en/dashboard");
  });

  it("forgets only the requested id", async () => {
    const { rememberRequestPage, forgetRequestPage, pageOfRequest } =
      await import("../request-pages");
    rememberRequestPage("req-1", "/one");
    rememberRequestPage("req-2", "/two");

    forgetRequestPage("req-1");

    expect(pageOfRequest("req-1")).toBeNull();
    expect(pageOfRequest("req-2")).toBe("/two");
  });

  it("overwrites the page of a request remembered twice", async () => {
    const { rememberRequestPage, pageOfRequest } =
      await import("../request-pages");

    rememberRequestPage("req-1", "/old");
    rememberRequestPage("req-1", "/new");

    expect(pageOfRequest("req-1")).toBe("/new");
  });

  it("keeps 200 requests and drops the oldest at 201", async () => {
    const { rememberRequestPage, pageOfRequest } =
      await import("../request-pages");
    for (let index = 0; index < 200; index += 1) {
      rememberRequestPage(`req-${index}`, `/p${index}`);
    }
    expect(pageOfRequest("req-0")).toBe("/p0");

    rememberRequestPage("req-200", "/p200");

    expect(pageOfRequest("req-0")).toBeNull();
    expect(pageOfRequest("req-1")).toBe("/p1");
    expect(pageOfRequest("req-200")).toBe("/p200");
  });
});

describe("request page store across bundles", () => {
  it("is held on globalThis under Symbol.for gatojs.devtools.requestPages", async () => {
    const { rememberRequestPage } = await import("../request-pages");

    rememberRequestPage("req-1", "/en/dashboard");

    expect(
      Reflect.get(globalThis, Symbol.for("gatojs.devtools.requestPages")),
    ).toBeDefined();
  });

  it("a freshly loaded copy sees a page recorded by the first copy", async () => {
    const first = await import("../request-pages");
    first.rememberRequestPage("req-1", "/en/dashboard");

    vi.resetModules();
    const second = await import("../request-pages");

    expect(second).not.toBe(first);
    expect(second.pageOfRequest("req-1")).toBe("/en/dashboard");
  });

  it("a fresh copy can forget what the first copy remembered", async () => {
    const first = await import("../request-pages");
    first.rememberRequestPage("req-1", "/en/dashboard");

    vi.resetModules();
    const second = await import("../request-pages");
    second.forgetRequestPage("req-1");

    expect(first.pageOfRequest("req-1")).toBeNull();
  });
});

describe("span processor page recording", () => {
  async function setup() {
    const { createDevtoolsSpanProcessor } = await import("../telemetry");
    const { getCollector } = await import("../instance");
    const { pageOfRequest } = await import("../request-pages");
    const collector = getCollector();
    collector.openSession();
    const provider = new BasicTracerProvider({
      spanProcessors: [createDevtoolsSpanProcessor(collector)],
    });
    return { tracer: provider.getTracer("t"), pageOfRequest };
  }

  it("records no page for a root span with non-string path attributes", async () => {
    const { tracer, pageOfRequest } = await setup();
    const span = tracer.startSpan("GET", {
      attributes: {
        "url.path": 5,
        "http.target": ["/x"],
        "next.route": 7,
      },
    });

    expect(pageOfRequest(span.spanContext().traceId)).toBeNull();
  });

  it("records nothing for a span with no page and keeps another request's page", async () => {
    const { tracer, pageOfRequest } = await setup();
    const known = tracer.startSpan("GET /en/dashboard", {
      attributes: { "http.target": "/en/dashboard" },
    });
    const unknown = tracer.startSpan("GET", { attributes: {} });

    expect(pageOfRequest(unknown.spanContext().traceId)).toBeNull();
    expect(pageOfRequest(known.spanContext().traceId)).toBe("/en/dashboard");
  });

  it("records the page of a root span and ignores a started child", async () => {
    const { tracer, pageOfRequest } = await setup();
    const root = tracer.startSpan("GET /en/dashboard", {
      attributes: { "http.target": "/en/dashboard?x=1" },
    });
    tracer.startSpan(
      "render route",
      { attributes: { "http.target": "/en/other" } },
      trace.setSpan(ROOT_CONTEXT, root),
    );

    expect(pageOfRequest(root.spanContext().traceId)).toBe("/en/dashboard");
  });

  it("forgets the page when the root span ends", async () => {
    const { tracer, pageOfRequest } = await setup();
    const root = tracer.startSpan("GET /en/dashboard", {
      attributes: { "http.target": "/en/dashboard" },
    });

    root.end();

    expect(pageOfRequest(root.spanContext().traceId)).toBeNull();
  });
});
