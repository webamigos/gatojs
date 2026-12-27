// @vitest-environment node
import { SpanKind } from "@opentelemetry/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import {
  clearSharedDevtoolsState,
  endHandleRequest,
  requestEntries,
  setupTelemetry,
  startHandleRequest,
} from "./next-spans";

const VERSION_CHECK = "https://registry.npmjs.org/-/package/next/dist-tags";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  clearSharedDevtoolsState();
});

describe("a span that is not a request to the app", () => {
  it.each([
    [
      "the version check of Next",
      `fetch GET ${VERSION_CHECK}`,
      {
        "next.span_type": "AppRender.fetch",
        "http.url": VERSION_CHECK,
        "http.method": "GET",
      },
    ],
    [
      "a fetch without a method in its name",
      `fetch ${VERSION_CHECK}`,
      { "http.url": VERSION_CHECK },
    ],
    [
      "a call of an HTTP client",
      "GET",
      {
        "url.full": "https://api.example.com/v1/items",
        "url.path": "/v1/items",
      },
    ],
  ])("makes no entry: %s", async (_name, name, attributes) => {
    const { sessionId, tracer } = setupTelemetry();

    tracer.startSpan(name, { kind: SpanKind.CLIENT, attributes }).end();

    expect(await requestEntries(sessionId)).toEqual([]);
  });

  it.each(["Instrumentation.register", "Instrumentation.loadModule"])(
    "makes no entry: %s",
    async (type) => {
      const { sessionId, tracer } = setupTelemetry();

      tracer
        .startSpan("instrumentation", {
          attributes: { "next.span_type": type },
        })
        .end();

      expect(await requestEntries(sessionId)).toEqual([]);
    },
  );
});

describe("a request to the app", () => {
  it("keeps its one entry when it calls another server", async () => {
    const { sessionId, tracer } = setupTelemetry();
    const request = startHandleRequest(tracer, {
      target: "/api/items",
      at: 10,
    });
    tracer
      .startSpan(`fetch GET ${VERSION_CHECK}`, { kind: SpanKind.CLIENT })
      .end();
    endHandleRequest(tracer, request, {
      route: "/api/items",
      status: 200,
      from: 10,
      to: 30,
      renders: false,
    });

    expect(
      (await requestEntries(sessionId)).map(({ data }) => data),
    ).toMatchObject([{ method: "GET", path: "/api/items", status: 200 }]);
  });

  it("is recorded when its span is of the server kind", async () => {
    const { sessionId, tracer } = setupTelemetry();

    tracer
      .startSpan("GET /api/items", {
        kind: SpanKind.SERVER,
        attributes: { "http.target": "/api/items", "http.status_code": 200 },
      })
      .end();

    expect(await requestEntries(sessionId)).toHaveLength(1);
  });
});
