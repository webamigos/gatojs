import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-node";
import { hideStorageLinkTokens, hideUrlCredentials, REDACTED } from "./redact";

type SpanAttributes = ReadableSpan["attributes"];
type SpanAttributeValue = SpanAttributes[string];

const WHOLE_URL_KEYS: ReadonlySet<string> = new Set([
  "http.target",
  "http.url",
  "url.full",
  "url.path",
]);
const DROPPED_KEYS: ReadonlySet<string> = new Set([
  "url.query",
  "url.fragment",
]);

const QUERY_TO_THE_END = /[?#][\s\S]*/;
// WHY: the query is optional so that a path without one is consumed too; when it was required,
// every slash of a long path started its own scan and the time grew with the square of the length.
const PATH_WITH_QUERY = /(\/[^\s?#]*)(?:[?#]\S+)?/g;
const NAMED_QUERY = /[?#][\w.%~$+&[\]-]+=\S*/g;
const ONE_TIME_ID =
  /(\/(?:reset-password|accept-invitation)\/)(?![:[])[^\s/?#]+/gi;

function hideOneTimeIds(text: string): string {
  return hideStorageLinkTokens(text).replace(ONE_TIME_ID, `$1${REDACTED}`);
}

// WHY: credentials go first, because a password may hold a raw `?` or `#`, and cutting there
// would leave its beginning in the address.
function cleanUrl(url: string): string {
  return hideOneTimeIds(hideUrlCredentials(url).replace(QUERY_TO_THE_END, ""));
}

function cleanText(text: string): string {
  return hideOneTimeIds(
    hideUrlCredentials(text)
      .replace(PATH_WITH_QUERY, "$1")
      .replace(NAMED_QUERY, ""),
  );
}

function cleanAttributeValue(
  key: string,
  value: SpanAttributeValue,
): SpanAttributeValue {
  const clean = WHOLE_URL_KEYS.has(key) ? cleanUrl : cleanText;
  if (typeof value === "string") {
    return clean(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      typeof item === "string" ? clean(item) : item,
    ) as SpanAttributeValue;
  }
  return value;
}

function cleanAttributes(attributes: SpanAttributes): SpanAttributes {
  return Object.fromEntries(
    Object.entries(attributes)
      .filter(([key]) => !DROPPED_KEYS.has(key))
      .map(([key, value]) => [key, cleanAttributeValue(key, value)]),
  );
}

function withCleanAttributes<T extends { attributes?: SpanAttributes }>(
  item: T,
): T {
  return item.attributes
    ? { ...item, attributes: cleanAttributes(item.attributes) }
    : item;
}

function cleanStatus(status: ReadableSpan["status"]): ReadableSpan["status"] {
  return status.message === undefined
    ? status
    : { ...status, message: cleanText(status.message) };
}

function cleanSpan(span: ReadableSpan): ReadableSpan {
  return {
    name: cleanText(span.name),
    kind: span.kind,
    spanContext: () => span.spanContext(),
    parentSpanContext: span.parentSpanContext,
    startTime: span.startTime,
    endTime: span.endTime,
    status: cleanStatus(span.status),
    attributes: cleanAttributes(span.attributes),
    links: span.links.map(withCleanAttributes),
    events: span.events.map((event) => ({
      ...withCleanAttributes(event),
      name: cleanText(event.name),
    })),
    duration: span.duration,
    ended: span.ended,
    resource: span.resource,
    instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount,
    droppedEventsCount: span.droppedEventsCount,
    droppedLinksCount: span.droppedLinksCount,
  };
}

export function hidePrivateUrlParts(exporter: SpanExporter): SpanExporter {
  return {
    export: (spans, resultCallback) =>
      exporter.export(spans.map(cleanSpan), resultCallback),
    forceFlush: async () => exporter.forceFlush?.(),
    shutdown: () => exporter.shutdown(),
  };
}
