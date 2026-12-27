import { SeverityNumber } from "@opentelemetry/api-logs";
import type { LogRecordProcessor, SdkLogRecord } from "@opentelemetry/sdk-logs";
import type {
  ReadableSpan,
  SpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import type {
  LogEntryData,
  RequestEntryData,
} from "@/shared/lib/devtools/kinds";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { redact, secretValuesFromEnv } from "@/shared/lib/redaction/redact";
import { setRequestIdResolver } from "./attribution";
import { setWithinBound } from "./bounded-map";
import type { Collector } from "./collector";
import { isDevtoolsEnabled } from "./enabled";
import { getCollector } from "./instance";
import { activeRequestId } from "./request-identity";
import { actionOfRequest, forgetRequestAction } from "./request-actions";
import {
  forgetRequestPage,
  pageOfRequest,
  pageOfRootSpan,
  rememberRequestPage,
} from "./request-pages";
import { createRequestTraces, type FinishedRequest } from "./request-traces";

export { PROXY_ONLY_GRACE_MS } from "./request-traces";

export interface SpanSummary {
  name: string;
  traceId: string;
  parentSpanId: string | null;
  attributes: Record<string, unknown>;
  durationMs: number;
  childNames: string[];
}

export interface RequestSpanEntry {
  requestId: string;
  data: RequestEntryData;
  durationMs: number;
}

const RENDER_ROUTE_PREFIX = "render route (app) ";
const RSC_PREFIX = "RSC ";
const CONSOLE_API_PREFIX = "/api/gato/devtools";

function renderedRouteOf(childNames: string[]): string | null {
  const name = childNames.find((child) =>
    child.startsWith(RENDER_ROUTE_PREFIX),
  );
  return name === undefined ? null : name.slice(RENDER_ROUTE_PREFIX.length);
}

function stringAttribute(
  attributes: Record<string, unknown>,
  key: string,
): string | null {
  const value = attributes[key];
  return typeof value === "string" ? value : null;
}

function statusOf(attributes: Record<string, unknown>): number | null {
  const value = attributes["http.status_code"];
  return typeof value === "number" ? value : null;
}

function requestTypeOf(
  actionId: string | null,
  rsc: boolean,
  renderedRoute: string | null,
  routeAttribute: string | null,
): RequestEntryData["type"] {
  if (actionId !== null) {
    return "action";
  }
  if (rsc) {
    return "rsc";
  }
  if (renderedRoute !== null) {
    return "page";
  }
  return routeAttribute === null ? "other" : "route-handler";
}

function withoutQuery(path: string): string {
  const queryStart = path.indexOf("?");
  return queryStart === -1 ? path : path.slice(0, queryStart);
}

function parseSpanName(name: string): {
  method: string;
  namePath: string | null;
  rsc: boolean;
} {
  const rsc = name.startsWith(RSC_PREFIX);
  const request = rsc ? name.slice(RSC_PREFIX.length) : name;
  const separator = request.indexOf(" ");
  return {
    method: separator === -1 ? request : request.slice(0, separator),
    namePath: separator === -1 ? null : request.slice(separator + 1),
    rsc,
  };
}

function requestPathOf(
  attributes: Record<string, unknown>,
  namePath: string | null,
): string {
  const path =
    stringAttribute(attributes, "url.path") ??
    stringAttribute(attributes, "http.target") ??
    stringAttribute(attributes, "next.route") ??
    namePath ??
    "";
  return withoutQuery(path);
}

function isConsoleTraffic(path: string): boolean {
  return (
    path === CONSOLE_API_PREFIX || path.startsWith(`${CONSOLE_API_PREFIX}/`)
  );
}

function rootSpanToEntry(span: SpanSummary): RequestSpanEntry | null {
  const { method, namePath, rsc } = parseSpanName(span.name);
  const path = requestPathOf(span.attributes, namePath);
  if (isConsoleTraffic(path)) {
    return null;
  }
  const actionId = stringAttribute(span.attributes, "next-action");
  const renderedRoute = renderedRouteOf(span.childNames);
  const routeAttribute = stringAttribute(span.attributes, "next.route");
  return {
    requestId: span.traceId,
    durationMs: span.durationMs,
    data: {
      method,
      path,
      route: renderedRoute ?? routeAttribute,
      status: statusOf(span.attributes),
      type: requestTypeOf(actionId, rsc, renderedRoute, routeAttribute),
      actionId,
    },
  };
}

export function spanToRequestEntry(span: SpanSummary): RequestSpanEntry | null {
  return span.parentSpanId === null ? rootSpanToEntry(span) : null;
}

function isDefined(value: string | undefined): value is string {
  return value !== undefined;
}

function durationMsBetween(root: ReadableSpan, answer: ReadableSpan): number {
  const [startSeconds, startNanos] = root.startTime;
  const [endSeconds, endNanos] = answer.endTime;
  return (
    (endSeconds - startSeconds) * 1000 + (endNanos - startNanos) / 1_000_000
  );
}

function definedAttributes(
  attributes: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(attributes).filter(
      ([, value]) => value !== undefined && value !== null,
    ),
  );
}

function attributesOfRequest(
  { root, answer, answeredByProxy }: FinishedRequest,
  actionId: string | null,
): Record<string, unknown> {
  const { "http.status_code": status, ...facts } = answer.attributes;
  return {
    ...facts,
    ...definedAttributes({
      "http.status_code": answeredByProxy ? null : status,
      "url.path": root.attributes["url.path"],
      "http.target": root.attributes["http.target"],
      "next-action": actionId,
    }),
  };
}

export function createDevtoolsSpanProcessor(
  collector: Collector,
): SpanProcessor {
  const renderRouteByTrace = new Map<string, string>();

  function rememberRenderRoute(span: ReadableSpan): void {
    const { traceId } = span.spanContext();
    if (
      span.name.startsWith(RENDER_ROUTE_PREFIX) &&
      !renderRouteByTrace.has(traceId)
    ) {
      setWithinBound(renderRouteByTrace, traceId, span.name);
    }
  }

  function forgetRequest(traceId: string): void {
    renderRouteByTrace.delete(traceId);
    forgetRequestPage(traceId);
    forgetRequestAction(traceId);
  }

  function record(entry: RequestSpanEntry, page: string | null): void {
    const secretValues = secretValuesFromEnv(process.env);
    const data = redact(entry.data, { secretValues });
    const safePage =
      page === null ? null : String(redact(page, { secretValues }));
    collector.insert(collector.reserve(), {
      session: collector.sessionOfRequest(entry.requestId),
      requestId: entry.requestId,
      page: safePage,
      kind: "request",
      module: null,
      durationMs: entry.durationMs,
      data,
    });
  }

  function recordFinished(request: FinishedRequest): void {
    const { root, answer } = request;
    const { traceId } = root.spanContext();
    const childNames = Array.of(renderRouteByTrace.get(traceId)).filter(
      isDefined,
    );
    const startPage = pageOfRequest(traceId);
    const attributes = attributesOfRequest(request, actionOfRequest(traceId));
    forgetRequest(traceId);
    if (collector.sessionCount() === 0) {
      return;
    }
    const entry = spanToRequestEntry({
      name: answer.name,
      traceId,
      parentSpanId: null,
      attributes,
      durationMs: durationMsBetween(root, answer),
      childNames,
    });
    if (entry !== null) {
      record(entry, pageOfRootSpan(attributes, answer.name) ?? startPage);
    }
  }

  const traces = createRequestTraces({
    onStarted(root) {
      const { traceId } = root.spanContext();
      forgetRequestAction(traceId);
      rememberRequestPage(traceId, pageOfRootSpan(root.attributes, root.name));
    },
    onFinished: recordFinished,
    onDropped: (root) => forgetRequest(root.spanContext().traceId),
  });

  async function dropWaiting(): Promise<void> {
    traces.dropWaiting();
  }

  return {
    onStart: traces.start,
    onEnd(span) {
      if (span.parentSpanContext !== undefined) {
        rememberRenderRoute(span);
      }
      traces.end(span);
    },
    forceFlush: dropWaiting,
    shutdown: dropWaiting,
  };
}

function levelOf(
  severityNumber: SeverityNumber | undefined,
): LogEntryData["level"] {
  const severity = severityNumber ?? 0;
  if (severity >= SeverityNumber.ERROR) {
    return "error";
  }
  if (severity >= SeverityNumber.WARN) {
    return "warn";
  }
  if (severity >= SeverityNumber.INFO) {
    return "info";
  }
  return "debug";
}

export function createDevtoolsLogProcessor(): LogRecordProcessor {
  return {
    onEmit(record: SdkLogRecord) {
      const data: LogEntryData = {
        level: levelOf(record.severityNumber),
        message: String(record.body),
        attributes: { ...record.attributes },
      };
      devtoolsProbe.record("log", () => data);
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}

export async function installDevtoolsTelemetry(): Promise<{
  spanProcessors: SpanProcessor[];
  logProcessors: LogRecordProcessor[];
}> {
  if (!isDevtoolsEnabled()) {
    return { spanProcessors: [], logProcessors: [] };
  }
  const collector = getCollector();
  setRequestIdResolver(activeRequestId);
  return {
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
    logProcessors: [createDevtoolsLogProcessor()],
  };
}
