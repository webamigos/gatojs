// @vitest-environment node
import { BasicTracerProvider } from "@opentelemetry/sdk-trace-base";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { getCollector } from "../instance";
import { createDevtoolsSpanProcessor } from "../telemetry";

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const VERIFY_TARGET = "/api/auth/magic-link/verify?token=abc&callbackURL=%2F";

const FIXED_IDS = {
  generateTraceId: () => "11111111111111111111111111111111",
  generateSpanId: () => "2222222222222222",
};

function recordedRequests(sessionId: string) {
  return getCollector()
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === "request");
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  removeDevtoolsSink();
  delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
});

describe("a magic link verify request in the dev console", () => {
  it.each([
    ["the span name", `GET ${VERIFY_TARGET}`, {}],
    ["http.target", "GET", { "http.target": VERIFY_TARGET }],
    ["url.path", "GET", { "url.path": VERIFY_TARGET }],
  ])(
    "keeps only the path and never the token when it comes from %s",
    async (_source, name, attributes) => {
      const collector = getCollector();
      const sessionId = collector.openSession();
      const provider = new BasicTracerProvider({
        idGenerator: FIXED_IDS,
        spanProcessors: [createDevtoolsSpanProcessor(collector)],
      });

      provider.getTracer("t").startSpan(name, { attributes }).end();
      await collector.settled();

      const entries = recordedRequests(sessionId);
      expect(
        entries.map((entry) => (entry.data as { path: string }).path),
      ).toEqual(["/api/auth/magic-link/verify"]);
      expect(JSON.stringify(entries)).not.toContain("abc");
    },
  );
});
