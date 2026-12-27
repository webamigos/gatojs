// @vitest-environment node
import {
  BasicTracerProvider,
  type ReadableSpan,
} from "@opentelemetry/sdk-trace-base";
import { describe, expect, it } from "vitest";
import { createRequestTraces, type FinishedRequest } from "../request-traces";

function requestSpan(): ReadableSpan {
  const span = new BasicTracerProvider().getTracer("t").startSpan("GET", {
    attributes: {
      "next.span_type": "BaseServer.handleRequest",
      "http.target": "/api/health",
      "http.status_code": 503,
    },
  });
  span.end();
  return span as unknown as ReadableSpan;
}

describe("the end of a request nobody tracked", () => {
  it.each([
    ["never started here", 0],
    ["was pushed out by 200 newer ones", 200],
  ])("is its own answer when it %s", (_label, newerRequests) => {
    const finished: FinishedRequest[] = [];
    const traces = createRequestTraces({
      onStarted: () => undefined,
      onFinished: (request) => finished.push(request),
      onDropped: () => undefined,
    });
    const span = requestSpan();
    if (newerRequests > 0) {
      traces.start(span);
    }
    for (let index = 0; index < newerRequests; index += 1) {
      traces.start(requestSpan());
    }

    traces.end(span);

    expect(finished).toHaveLength(1);
    expect(finished[0]).toEqual({
      root: span,
      answer: span,
      answeredByProxy: false,
    });
    expect(finished[0].root).toBe(span);
    expect(finished[0].answer).toBe(span);
  });
});
