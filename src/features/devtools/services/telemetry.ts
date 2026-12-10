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

export function spanToRequestEntry(span: SpanSummary): RequestSpanEntry | null {
  if (span.parentSpanId !== null) {
    return null;
  }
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

function durationMsOf(span: ReadableSpan): number {
  return span.duration[0] * 1000 + span.duration[1] / 1_000_000;
}

export function createDevtoolsSpanProcessor(
  collector: Collector,
): SpanProcessor {
  const childNamesByTrace = new Map<string, string[]>();

  function rememberChild(traceId: string, name: string): void {
    const names = childNamesByTrace.get(traceId) ?? [];
    names.push(name);
    childNamesByTrace.set(traceId, names);
    if (childNamesByTrace.size > MAX_TRACKED_TRACES) {
      const oldest = childNamesByTrace.keys().next().value as string;
      childNamesByTrace.delete(oldest);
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
    onStart() {},
    onEnd(span) {
      const traceId = span.spanContext().traceId;
      const parentSpanId = span.parentSpanContext?.spanId ?? null;
      if (parentSpanId !== null) {
        rememberChild(traceId, span.name);
        return;
      }
      const childNames = childNamesByTrace.get(traceId) ?? [];
      childNamesByTrace.delete(traceId);
      if (collector.sessionCount() === 0) {
        return;
      }
      const entry = spanToRequestEntry({
        name: span.name,
        traceId,
        parentSpanId,
        attributes: { ...span.attributes },
        durationMs: durationMsOf(span),
        childNames,
      });
      if (entry !== null) {
        record(entry);
      }
    },
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
}

function levelOf(severity: SeverityNumber | undefined): LogEntryData["level"] {
  if (severity !== undefined && severity >= SeverityNumber.ERROR) {
    return "error";
  }
  if (severity !== undefined && severity >= SeverityNumber.WARN) {
    return "warn";
  }
  if (severity !== undefined && severity >= SeverityNumber.INFO) {
    return "info";
  }
  return "debug";
}

export function createDevtoolsLogProcessor(
  collector: Collector,
): LogRecordProcessor {
  return {
    onEmit(record: SdkLogRecord) {
      if (collector.sessionCount() === 0) {
        return;
      }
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
    logProcessors: [createDevtoolsLogProcessor(collector)],
  };
}
