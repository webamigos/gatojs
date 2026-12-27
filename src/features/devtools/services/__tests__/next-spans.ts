import { ROOT_CONTEXT, trace } from "@opentelemetry/api";
import type { HrTime, Span, SpanContext, Tracer } from "@opentelemetry/api";
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { getCollector } from "../instance";
import { createDevtoolsSpanProcessor } from "../telemetry";

const EPOCH_SECONDS = 1_798_361_100;

export const UNKNOWN_REMOTE_PARENT: SpanContext = {
  traceId: "11111111111111111111111111111111",
  spanId: "2222222222222222",
  traceFlags: 1,
  isRemote: true,
};

function atMs(ms: number): HrTime {
  return [EPOCH_SECONDS + Math.floor(ms / 1000), (ms % 1000) * 1_000_000];
}

function nextAttributes(type: string, name: string) {
  return {
    "next.span_category": "nextjs",
    "next.span_name": name,
    "next.span_type": type,
  };
}

function endedChild(
  tracer: Tracer,
  parent: Span,
  name: string,
  attributes: Record<string, string>,
  from: number,
  to: number,
): void {
  tracer
    .startSpan(
      name,
      { startTime: atMs(from), attributes },
      trace.setSpan(ROOT_CONTEXT, parent),
    )
    .end(atMs(to));
}

export function startHandleRequest(
  tracer: Tracer,
  options: {
    target: string;
    at: number;
    method?: string;
    remoteParent?: SpanContext;
  },
): Span {
  const method = options.method ?? "GET";
  return tracer.startSpan(
    method,
    {
      startTime: atMs(options.at),
      attributes: {
        ...nextAttributes("BaseServer.handleRequest", method),
        "http.method": method,
        "http.target": options.target,
      },
    },
    options.remoteParent === undefined
      ? ROOT_CONTEXT
      : trace.setSpanContext(ROOT_CONTEXT, {
          ...options.remoteParent,
          isRemote: true,
        }),
  );
}

interface ProxyStep {
  target: string;
  from: number;
  to: number;
  method?: string;
  rsc?: boolean;
  remoteParent?: SpanContext;
}

export function startProxy(
  tracer: Tracer,
  options: Omit<ProxyStep, "rsc">,
): Span {
  const { target, from, to, method = "GET" } = options;
  const span = startHandleRequest(tracer, {
    target,
    at: from,
    method,
    remoteParent: options.remoteParent,
  });
  endedChild(
    tracer,
    span,
    `middleware ${method}`,
    {
      ...nextAttributes("Middleware.execute", `middleware ${method}`),
      "http.target": target,
      "http.method": method,
    },
    from + 1,
    to - 1,
  );
  return span;
}

export function endProxy(
  span: Span,
  options: { to: number; method?: string; rsc?: boolean },
): void {
  const { to, method = "GET", rsc = false } = options;
  span.setAttributes({
    "http.status_code": 200,
    "next.rsc": rsc,
    "next.bubble": true,
  });
  if (rsc) {
    span.updateName(`RSC ${method}`);
  }
  span.end(atMs(to));
}

export function runProxy(tracer: Tracer, options: ProxyStep): Span {
  const span = startProxy(tracer, options);
  endProxy(span, options);
  return span;
}

export function runSpan(
  tracer: Tracer,
  options: {
    name: string;
    type: string;
    from: number;
    to: number;
    parent?: SpanContext;
  },
): Span {
  const span = tracer.startSpan(
    options.name,
    {
      startTime: atMs(options.from),
      attributes: {
        ...nextAttributes(options.type, options.name),
        "http.method": "GET",
        "http.target": "/en/users",
      },
    },
    options.parent === undefined
      ? ROOT_CONTEXT
      : trace.setSpanContext(ROOT_CONTEXT, options.parent),
  );
  span.end(atMs(options.to));
  return span;
}

export function startRender(
  tracer: Tracer,
  proxySpan: Span,
  options: { target: string; at: number; method?: string },
): Span {
  return startHandleRequest(tracer, {
    ...options,
    remoteParent: proxySpan.spanContext(),
  });
}

export function endHandleRequest(
  tracer: Tracer,
  span: Span,
  options: {
    route: string;
    status: number;
    from: number;
    to: number;
    method?: string;
    rsc?: boolean;
    renders?: boolean;
  },
): void {
  const { route, status, from, to, method = "GET", rsc = false } = options;
  endedChild(
    tracer,
    span,
    "resolve page components",
    {
      ...nextAttributes(
        "NextNodeServer.findPageComponents",
        "resolve page components",
      ),
      "next.route": route,
    },
    from + 1,
    from + 2,
  );
  if (options.renders ?? true) {
    const name = `render route (app) ${route}`;
    endedChild(
      tracer,
      span,
      name,
      {
        ...nextAttributes("AppRender.getBodyResult", name),
        "next.route": route,
      },
      from + 3,
      to - 1,
    );
  }
  const name = `${rsc ? "RSC " : ""}${method} ${route}`;
  span.setAttributes({
    "next.span_name": name,
    "http.status_code": status,
    "next.rsc": rsc,
    "next.route": route,
    "http.route": route,
  });
  span.updateName(name);
  span.end(atMs(to));
}

export function setupTelemetry() {
  const collector = getCollector();
  const sessionId = collector.openSession();
  const processor = createDevtoolsSpanProcessor(collector);
  const provider = new BasicTracerProvider({ spanProcessors: [processor] });
  return { collector, sessionId, processor, tracer: provider.getTracer("t") };
}

export async function recordedEntries(sessionId: string, loopback = true) {
  const collector = getCollector();
  await collector.settled();
  return collector.entriesFor(sessionId, { since: 0, limit: 1000, loopback })
    .entries;
}

export async function requestEntries(sessionId: string, loopback = true) {
  const entries = await recordedEntries(sessionId, loopback);
  return entries.filter((entry) => entry.kind === "request");
}

export function clearSharedDevtoolsState(): void {
  for (const symbol of Object.getOwnPropertySymbols(globalThis)) {
    if (symbol.description?.startsWith("gatojs.devtools.")) {
      Reflect.deleteProperty(globalThis, symbol);
    }
  }
}
