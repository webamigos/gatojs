// @vitest-environment node
import { SpanStatusCode } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { describe, expect, it } from "vitest";
import { hidePrivateUrlParts } from "../private-url-span-exporter";

const TOKEN =
  "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_x3LmN8pVt2YbHs5DfGjK1aZcXe9RuTiOqWl";

async function exportedSpan() {
  const memory = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(hidePrivateUrlParts(memory))],
  });
  const span = provider
    .getTracer("probe")
    .startSpan(`GET /shared/quotes/${TOKEN}`, {
      attributes: {
        "http.target": `/pl/shared/quotes/${TOKEN}?x=1`,
        "http.url": `https://app.example.test/shared/quotes/${TOKEN}`,
        "url.full": `https://app.example.test/api/shared/quotes/${TOKEN}/file`,
        "url.path": `/shared/quotes/${TOKEN}`,
        "next.route": "/[locale]/shared/quotes/[token]",
        "app.callback": `%2Fshared%2Fquotes%2F${TOKEN}`,
        "app.paths": [`/shared/quotes/${TOKEN}`, "/dashboard"],
      },
      links: [
        {
          context: {
            traceId: "0af7651916cd43dd8448eb211c80319c",
            spanId: "b7ad6b7169203331",
            traceFlags: 1,
          },
          attributes: { "url.path": `/shared/quotes/${TOKEN}` },
        },
      ],
    });
  span.addEvent(`redirect to /shared/quotes/${TOKEN}`, {
    "exception.message": `No answer from /shared/quotes/${TOKEN} in time`,
  });
  span.setStatus({
    code: SpanStatusCode.ERROR,
    message: `No answer from /shared/quotes/${TOKEN} in time`,
  });
  span.end();
  await provider.forceFlush();
  const [exported] = memory.getFinishedSpans();
  return exported;
}

describe("the token of a share link in an exported span", () => {
  it("is hidden in the name, the attributes and the status", async () => {
    const exported = await exportedSpan();

    expect(exported.name).toBe("GET /shared/quotes/[REDACTED]");
    expect(exported.attributes).toEqual({
      "http.target": "/pl/shared/quotes/[REDACTED]",
      "http.url": "https://app.example.test/shared/quotes/[REDACTED]",
      "url.full": "https://app.example.test/api/shared/quotes/[REDACTED]/file",
      "url.path": "/shared/quotes/[REDACTED]",
      "next.route": "/[locale]/shared/quotes/[token]",
      "app.callback": "%2Fshared%2Fquotes%2F[REDACTED]",
      "app.paths": ["/shared/quotes/[REDACTED]", "/dashboard"],
    });
    expect(exported.status.message).toBe(
      "No answer from /shared/quotes/[REDACTED] in time",
    );
  });

  it("is hidden in the events and the links", async () => {
    const { events, links } = await exportedSpan();

    expect(events).toMatchObject([
      {
        name: "redirect to /shared/quotes/[REDACTED]",
        attributes: {
          "exception.message":
            "No answer from /shared/quotes/[REDACTED] in time",
        },
      },
    ]);
    expect(links).toMatchObject([
      { attributes: { "url.path": "/shared/quotes/[REDACTED]" } },
    ]);
  });

  it("is nowhere in the span", async () => {
    const { name, attributes, status, events, links } = await exportedSpan();

    expect(
      JSON.stringify({ name, attributes, status, events, links }),
    ).not.toContain(TOKEN);
  });
});
