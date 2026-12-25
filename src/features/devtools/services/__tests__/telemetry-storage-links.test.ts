// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devtoolsProbe, removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { setRequestIdResolver } from "../attribution";
import { ensureSinkInstalled, getCollector } from "../instance";
import { createDevtoolsSpanProcessor } from "../telemetry";

const headersMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({ headers: headersMock }));

const TOKEN = "eyJrIjoiYSJ9.Zm9v-YmFy_YmF6";
const SHARED_STATE = [
  "gatojs.devtools.collector",
  "gatojs.devtools.requestIdResolver",
  "gatojs.devtools.requestPages",
];

function setup() {
  const collector = getCollector();
  const sessionId = collector.openSession();
  const provider = new BasicTracerProvider({
    spanProcessors: [createDevtoolsSpanProcessor(collector)],
  });
  return { collector, sessionId, tracer: provider.getTracer("t") };
}

function entriesOf(sessionId: string) {
  return getCollector().entriesFor(sessionId, {
    since: 0,
    limit: 100,
    loopback: true,
  }).entries;
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  headersMock.mockReset();
  headersMock.mockRejectedValue(new Error("outside a request scope"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  for (const name of SHARED_STATE) {
    Reflect.deleteProperty(globalThis, Symbol.for(name));
  }
});

describe("a storage link in the dev console", () => {
  it.each([
    ["url.path", `/api/storage/links/${TOKEN}`],
    ["http.target", `/api/storage/links/${TOKEN}?part=1`],
  ])(
    "loses its token in the path and the page of a request seen through %s",
    async (attribute, path) => {
      const { collector, sessionId, tracer } = setup();

      tracer.startSpan("GET", { attributes: { [attribute]: path } }).end();
      await collector.settled();

      const [entry] = entriesOf(sessionId);
      expect(entry.page).toBe("/api/storage/links/[REDACTED]");
      expect(entry.data).toMatchObject({
        path: "/api/storage/links/[REDACTED]",
      });
    },
  );

  it("loses its token in the page of a command recorded during the request", async () => {
    const { collector, sessionId, tracer } = setup();
    ensureSinkInstalled();
    const root = tracer.startSpan("PUT", {
      attributes: { "url.path": `/api/storage/links/${TOKEN}` },
    });
    setRequestIdResolver(() => root.spanContext().traceId);
    collector.bindRequest(root.spanContext().traceId, sessionId);

    devtoolsProbe.record("command", () => ({
      name: "reports.start",
      input: { url: `https://app.example.test/api/storage/links/${TOKEN}` },
    }));
    await collector.settled();

    const [entry] = entriesOf(sessionId);
    expect(entry.page).toBe("/api/storage/links/[REDACTED]");
    expect(entry.data).toMatchObject({
      input: { url: "https://app.example.test/api/storage/links/[REDACTED]" },
    });
  });
});
