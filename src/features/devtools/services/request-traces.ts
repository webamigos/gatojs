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

function isRootSpan(span: ReadableSpan): boolean {
  return (
    span.parentSpanContext === undefined &&
    span.kind !== SpanKind.CLIENT &&
    !String(span.attributes[SPAN_TYPE]).startsWith(INSTRUMENTATION_PREFIX)
  );
}

function comesFromAnotherProcess(span: ReadableSpan): boolean {
  return (
    span.parentSpanContext?.isRemote === true &&
    span.attributes[SPAN_TYPE] === HANDLE_REQUEST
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

  function finish(request: FinishedRequest): void {
    tracked.delete(request.root.spanContext().traceId);
    deps.onFinished(request);
  }

  function waitForRender(request: TrackedRequest): void {
    const { root } = request;
    request.wait = setTimeout(
      () => finish({ root, answer: root, answeredByProxy: true }),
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
      const request = tracked.get(span.spanContext().traceId);
      if (
        isRootSpan(span) ||
        (request === undefined && comesFromAnotherProcess(span))
      ) {
        track(span);
        return;
      }
      if (
        request !== undefined &&
        request.root.spanContext().spanId === span.parentSpanContext?.spanId
      ) {
        startStep(request, span);
      }
    },
    end(span) {
      const { traceId, spanId } = span.spanContext();
      const request = tracked.get(traceId);
      const isTrackedRoot = request?.root.spanContext().spanId === spanId;
      if (request?.proxied && isTrackedRoot) {
        if (request.renderSpanId === null) {
          waitForRender(request);
        }
        return;
      }
      if (request?.renderSpanId === spanId) {
        finish({ root: request.root, answer: span, answeredByProxy: false });
        return;
      }
      if (isTrackedRoot || isRootSpan(span)) {
        finish({ root: span, answer: span, answeredByProxy: false });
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
