import { SpanKind } from "@opentelemetry/api";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { setWithinBound } from "./bounded-map";

export const PROXY_ONLY_GRACE_MS = 10_000;

const SPAN_TYPE = "next.span_type";
const HANDLE_REQUEST = "BaseServer.handleRequest";
const PROXY = "Middleware.execute";
const INSTRUMENTATION_PREFIX = "Instrumentation.";

export interface FinishedRequest {
  root: ReadableSpan;
  answer: ReadableSpan;
  answeredByProxy: boolean;
}

export interface RequestTracesDeps {
  onStarted: (root: ReadableSpan) => void;
  onFinished: (request: FinishedRequest) => void;
  onDropped: (root: ReadableSpan) => void;
}

export interface RequestTraces {
  start: (span: ReadableSpan) => void;
  end: (span: ReadableSpan) => void;
  dropWaiting: () => void;
}

interface TrackedRequest {
  root: ReadableSpan;
  proxied: boolean;
  renderSpanId: string | null;
  wait: NodeJS.Timeout | undefined;
}

function isNeverARequest(span: ReadableSpan): boolean {
  return (
    span.kind === SpanKind.CLIENT ||
    String(span.attributes[SPAN_TYPE]).startsWith(INSTRUMENTATION_PREFIX)
  );
}

// WHY: Next ends the span of a proxied request right after the proxy, always with status 200,
// and renders the page in a second span whose remote parent is the first one.
export function createRequestTraces(deps: RequestTracesDeps): RequestTraces {
  const tracked = new Map<string, TrackedRequest>();

  function track(root: ReadableSpan): void {
    const dropped = setWithinBound(tracked, root.spanContext().traceId, {
      root,
      proxied: false,
      renderSpanId: null,
      wait: undefined,
    });
    clearTimeout(dropped?.wait);
    deps.onStarted(root);
  }

  function finish(
    request: TrackedRequest,
    answer: ReadableSpan,
    answeredByProxy: boolean,
  ): void {
    clearTimeout(request.wait);
    tracked.delete(request.root.spanContext().traceId);
    deps.onFinished({ root: request.root, answer, answeredByProxy });
  }

  function finishWithoutRender(request: TrackedRequest): void {
    finish(request, request.root, true);
  }

  function waitForRender(request: TrackedRequest): void {
    request.wait = setTimeout(
      () => finishWithoutRender(request),
      PROXY_ONLY_GRACE_MS,
    );
    request.wait.unref();
  }

  function startStep(request: TrackedRequest, step: ReadableSpan): void {
    const type = step.attributes[SPAN_TYPE];
    if (type === PROXY) {
      request.proxied = true;
    }
    if (
      type === HANDLE_REQUEST &&
      request.proxied &&
      request.renderSpanId === null
    ) {
      request.renderSpanId = step.spanContext().spanId;
      clearTimeout(request.wait);
      request.wait = undefined;
    }
  }

  return {
    start(span) {
      const parent = span.parentSpanContext;
      if (parent === undefined) {
        if (!isNeverARequest(span)) {
          track(span);
        }
        return;
      }
      const request = tracked.get(span.spanContext().traceId);
      if (request?.root.spanContext().spanId === parent.spanId) {
        startStep(request, span);
        return;
      }
      if (!parent.isRemote || span.attributes[SPAN_TYPE] !== HANDLE_REQUEST) {
        return;
      }
      if (request === undefined) {
        track(span);
      } else if (request.wait !== undefined) {
        // WHY: a client may send one traceparent with several requests; nothing of the app
        // runs while a request waits, so this span is the next request, not a call of its page.
        finishWithoutRender(request);
        track(span);
      }
    },
    end(span) {
      const { traceId, spanId } = span.spanContext();
      const request = tracked.get(traceId);
      if (request?.renderSpanId === spanId) {
        finish(request, span, false);
        return;
      }
      if (request?.root.spanContext().spanId === spanId) {
        if (request.proxied) {
          waitForRender(request);
        } else {
          finish(request, span, false);
        }
        return;
      }
      if (span.parentSpanContext === undefined && !isNeverARequest(span)) {
        deps.onFinished({ root: span, answer: span, answeredByProxy: false });
      }
    },
    dropWaiting() {
      for (const [traceId, request] of tracked) {
        if (request.wait !== undefined) {
          clearTimeout(request.wait);
          tracked.delete(traceId);
          deps.onDropped(request.root);
        }
      }
    },
  };
}
