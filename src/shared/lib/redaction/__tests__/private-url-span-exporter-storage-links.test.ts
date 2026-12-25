// @vitest-environment node
import { SpanStatusCode } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { describe, expect, it } from "vitest";
import { hidePrivateUrlParts } from "../private-url-span-exporter";

const TOKEN = "eyJrIjoiYSJ9.Zm9v-YmFy_YmF6";

describe("the token of a storage link in an exported span", () => {
  it("is hidden in the name, the attributes and the status", async () => {
    const memory = new InMemorySpanExporter();
    const provider = new NodeTracerProvider({
      spanProcessors: [new SimpleSpanProcessor(hidePrivateUrlParts(memory))],
    });
    const span = provider
      .getTracer("probe")
      .startSpan(`GET /api/storage/links/${TOKEN}`, {
        attributes: {
          "http.target": `/api/storage/links/${TOKEN}`,
          "http.url": `https://app.example.test/api/storage/links/${TOKEN}`,
          "url.path": `/api/storage/links/${TOKEN}`,
          "next.route": "/api/storage/links/[token]",
        },
      });
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: `No answer from /api/storage/links/${TOKEN} in time`,
    });
    span.end();
    await provider.forceFlush();

    const [exported] = memory.getFinishedSpans();
    expect(exported.name).toBe("GET /api/storage/links/[REDACTED]");
    expect(exported.attributes).toEqual({
      "http.target": "/api/storage/links/[REDACTED]",
      "http.url": "https://app.example.test/api/storage/links/[REDACTED]",
      "url.path": "/api/storage/links/[REDACTED]",
      "next.route": "/api/storage/links/[token]",
    });
    expect(exported.status.message).toBe(
      "No answer from /api/storage/links/[REDACTED] in time",
    );
  });
});
