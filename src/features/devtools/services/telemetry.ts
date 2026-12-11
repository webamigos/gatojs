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
import type { Collector } from "./collector";
import { isDevtoolsEnabled } from "./enabled";
import { getCollector } from "./instance";
import { activeRequestId } from "./request-identity";
import {
  forgetRequestPage,
  pageOfRootSpan,
  rememberRequestPage,
} from "./request-pages";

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
const MAX_TRACKED_TRACES = 200;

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
  renderedRoute: string | null,
  routeAttribute: string | null,
): RequestEntryData["type"] {
  if (actionId !== null) {
    return "action";
  }
  if (renderedRoute !== null) {
    return "page";
  }
  return routeAttribute === null ? "other" : "route-handler";
}

function rootSpanToEntry(span: SpanSummary): RequestSpanEntry {
  const separator = span.name.indexOf(" ");
  const method = separator === -1 ? span.name : span.name.slice(0, separator);
  const path = separator === -1 ? "" : span.name.slice(separator + 1);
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
      type: requestTypeOf(actionId, renderedRoute, routeAttribute),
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

function durationMsOf(span: ReadableSpan): number {
  return span.duration[0] * 1000 + span.duration[1] / 1_000_000;
}

export function createDevtoolsSpanProcessor(
  collector: Collector,
): SpanProcessor {
  const renderRouteByTrace = new Map<string, string>();

  function rememberChild(traceId: string, name: string): void {
    if (
      !name.startsWith(RENDER_ROUTE_PREFIX) ||
      renderRouteByTrace.has(traceId)
    ) {
      return;
    }
    renderRouteByTrace.set(traceId, name);
    if (renderRouteByTrace.size > MAX_TRACKED_TRACES) {
      const oldest = renderRouteByTrace.keys().next().value as string;
      renderRouteByTrace.delete(oldest);
    }
  }

  function record(entry: RequestSpanEntry): void {
    const data = redact(entry.data, {
      secretValues: secretValuesFromEnv(process.env),
    });
    collector.insert(collector.reserve(), {
      session: collector.sessionOfRequest(entry.requestId),
      requestId: entry.requestId,
      page: null,
      kind: "request",
      module: null,
      durationMs: entry.durationMs,
      data,
    });
  }

  return {
    onStart(span) {
      if (span.parentSpanContext === undefined) {
        rememberRequestPage(
          span.spanContext().traceId,
          pageOfRootSpan(span.attributes),
        );
      }
    },
    onEnd(span) {
      const traceId = span.spanContext().traceId;
      const parentSpanId = span.parentSpanContext?.spanId ?? null;
      if (parentSpanId !== null) {
        rememberChild(traceId, span.name);
        return;
      }
      const childNames = Array.of(renderRouteByTrace.get(traceId)).filter(
        isDefined,
      );
      renderRouteByTrace.delete(traceId);
      forgetRequestPage(traceId);
      if (collector.sessionCount() === 0) {
        return;
      }
      record(
        rootSpanToEntry({
          name: span.name,
          traceId,
          parentSpanId,
          attributes: { ...span.attributes },
          durationMs: durationMsOf(span),
          childNames,
        }),
      );
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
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
