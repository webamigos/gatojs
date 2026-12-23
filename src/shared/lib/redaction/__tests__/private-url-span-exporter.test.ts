// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { SpanKind, SpanStatusCode, type Span } from "@opentelemetry/api";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
  type ReadableSpan,
  type SpanExporter,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { describe, expect, it, vi } from "vitest";
import { hidePrivateUrlParts } from "../private-url-span-exporter";

interface Recorded {
  exported: ReadableSpan;
  original: ReadableSpan;
}

async function recordSpan(
  name: string,
  write: (span: Span) => void = () => undefined,
): Promise<Recorded> {
  const memory = new InMemorySpanExporter();
  const originals: ReadableSpan[] = [];
  const otherProcessor: SpanProcessor = {
    onStart: () => undefined,
    onEnd: (span) => void originals.push(span),
    forceFlush: async () => undefined,
    shutdown: async () => undefined,
  };
  const provider = new NodeTracerProvider({
    spanProcessors: [
      new SimpleSpanProcessor(hidePrivateUrlParts(memory)),
      otherProcessor,
    ],
  });
  const span = provider.getTracer("probe").startSpan(name);
  write(span);
  span.end();
  await provider.forceFlush();
  const finished = memory.getFinishedSpans();
  expect(finished).toHaveLength(1);
  return { exported: finished[0], original: originals[0] };
}

async function exportedAttribute(key: string, value: string | string[]) {
  const { exported } = await recordSpan("GET", (span) =>
    span.setAttribute(key, value),
  );
  return exported.attributes[key];
}

async function exportedStatusMessage(message: string) {
  const { exported } = await recordSpan("GET", (span) =>
    span.setStatus({ code: SpanStatusCode.ERROR, message }),
  );
  return exported.status.message;
}

describe("URL attributes of an exported span", () => {
  it.each([
    ["http.target", "/reset-password?token=abc", "/reset-password"],
    [
      "http.url",
      "https://app.test/users?search=jan%40acme.test",
      "https://app.test/users",
    ],
    [
      "url.full",
      "https://app.test/magic-link?token=abc&next=%2F",
      "https://app.test/magic-link",
    ],
    ["url.path", "/reset-password?token=abc", "/reset-password"],
    [
      "http.url",
      "https://app.test/callback#access_token=abc",
      "https://app.test/callback",
    ],
    ["http.url", "https://app.test/a#state=jan nowak", "https://app.test/a"],
    ["http.target", "/users?search=jan nowak", "/users"],
    ["http.url", "https://api.test/find?q=jan nowak", "https://api.test/find"],
    ["url.full", "https://api.test/find?q=jan nowak", "https://api.test/find"],
    ["url.path", "/find?q=jan nowak", "/find"],
    ["http.target", "/users?a=1?token=abc", "/users"],
    ["http.target", "/users?", "/users"],
    ["http.target", "reset-password?token=abc", "reset-password"],
    ["http.target", "?token=abc", ""],
    ["http.target", "//app.test/users?token=abc", "//app.test/users"],
    ["http.url", "http://[broken?token=abc", "http://[broken"],
    ["http.url", "https://%zz/users?token=%zz", "https://%zz/users"],
  ])("%s %s → %s", async (key, value, expected) => {
    expect(await exportedAttribute(key, value)).toBe(expected);
  });

  it("url.query and url.fragment are not exported at all", async () => {
    const { exported } = await recordSpan("GET", (span) =>
      span.setAttributes({
        "url.query": "token=abc",
        "url.fragment": "access_token=abc",
        "url.scheme": "https",
      }),
    );

    expect(exported.attributes).toEqual({ "url.scheme": "https" });
  });

  it("every entry of a header attribute loses its query", async () => {
    expect(
      await exportedAttribute("http.request.header.referer", [
        "https://app.test/reset-password?token=abc",
        "https://app.test/users",
      ]),
    ).toEqual(["https://app.test/reset-password", "https://app.test/users"]);
  });

  it("a redirect location under a key nobody listed loses its query", async () => {
    expect(
      await exportedAttribute(
        "custom.redirect",
        "/reset-password?token=abc&callbackURL=%2F",
      ),
    ).toBe("/reset-password");
  });

  it("a long path in a text attribute stays and is cleaned in time", async () => {
    const path = "/".repeat(100_000);
    const start = performance.now();

    const exported = await exportedAttribute("custom.path", path);

    expect(performance.now() - start).toBeLessThan(2_000);
    expect(exported).toBe(path);
  });

  test.prop([fc.string({ unit: "binary" })])(
    "whatever the query holds, http.target ends before it",
    async (query) => {
      expect(await exportedAttribute("http.target", `/users?${query}`)).toBe(
        "/users",
      );
    },
  );
});

describe("the name of an exported span", () => {
  it("an outgoing fetch keeps method and address, in the name and in next.span_name", async () => {
    const { exported } = await recordSpan(
      "fetch GET https://api.test/users?search=jan%40acme.test",
      (span) =>
        span.setAttribute(
          "next.span_name",
          "fetch GET https://api.test/users?search=jan%40acme.test",
        ),
    );

    expect(exported.name).toBe("fetch GET https://api.test/users");
    expect(exported.attributes).toEqual({
      "next.span_name": "fetch GET https://api.test/users",
    });
  });

  it("a name changed after the start is cleaned too", async () => {
    const { exported } = await recordSpan("GET", (span) =>
      span.updateName("GET /reset-password?token=abc"),
    );

    expect(exported.name).toBe("GET /reset-password");
  });

  test.prop([fc.stringMatching(/^[\w%&=.+()'!*~;:@,$/?-]+$/)])(
    "every character a URL allows in a query is cut from the name",
    async (query) => {
      const { exported } = await recordSpan(
        `fetch GET https://api.test/users?${query}`,
      );

      expect(exported.name).toBe("fetch GET https://api.test/users");
    },
  );
});

describe("one-time ids in the path of an exported span", () => {
  it.each([
    [
      "/api/auth/reset-password/abc123?callbackURL=%2Freset-password",
      "/api/auth/reset-password/[REDACTED]",
    ],
    [
      "https://app.test/api/auth/reset-password/abc123",
      "https://app.test/api/auth/reset-password/[REDACTED]",
    ],
    ["/accept-invitation/inv_123", "/accept-invitation/[REDACTED]"],
    [
      "/en/accept-invitation/11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
      "/en/accept-invitation/[REDACTED]",
    ],
    [
      "/pl/accept-invitation/inv_123?_rsc=1",
      "/pl/accept-invitation/[REDACTED]",
    ],
    ["/accept-invitation/inv_123/", "/accept-invitation/[REDACTED]/"],
  ])("http.target %s → %s", async (value, expected) => {
    expect(await exportedAttribute("http.target", value)).toBe(expected);
  });

  it("is hidden in the span name and in an error message", async () => {
    const { exported } = await recordSpan(
      "fetch GET https://app.test/api/auth/reset-password/abc123?callbackURL=%2F",
      (span) =>
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: "No answer from /accept-invitation/inv_123 in time",
        }),
    );

    expect(exported.name).toBe(
      "fetch GET https://app.test/api/auth/reset-password/[REDACTED]",
    );
    expect(exported.status.message).toBe(
      "No answer from /accept-invitation/[REDACTED] in time",
    );
  });

  it.each([
    ["http.target", "/reset-password"],
    ["http.target", "/reset-password/"],
    ["http.target", "/webhooks/wh_123"],
    ["http.route", "/reset-password/:token"],
    ["next.route", "/[locale]/accept-invitation/[id]"],
    ["next.span_name", "handler /reset-password/:token"],
  ])("%s %s has no one-time id and stays", async (key, value) => {
    expect(await exportedAttribute(key, value)).toBe(value);
  });
});

describe("credentials in a URL of an exported span", () => {
  const login = ["jan", "hunter2"].join(":");
  const apiUrl = ["https://", login, "@api.test/users"].join("");
  const tokenOnlyUrl = ["https://", "ghp123", "@api.test/users"].join("");
  const databaseUrl = [
    "postgresql://",
    login,
    "@db.test:5432/app?schema=public",
  ].join("");

  it.each([
    ["http.url", apiUrl, "https://[REDACTED]@api.test/users"],
    [
      "url.full",
      `${apiUrl}?search=jan nowak`,
      "https://[REDACTED]@api.test/users",
    ],
    ["http.url", tokenOnlyUrl, "https://[REDACTED]@api.test/users"],
    ["server.address", databaseUrl, "postgresql://[REDACTED]@db.test:5432/app"],
  ])("are replaced in %s, case %#", async (key, value, expected) => {
    expect(await exportedAttribute(key, value)).toBe(expected);
  });

  it("are replaced when the password holds a raw ? and #, in http.url and in the span name", async () => {
    const urlWithQuery = [
      "https://",
      ["jan", "a?b#c"].join(":"),
      "@api.test/users?x=1",
    ].join("");

    const { exported } = await recordSpan(`fetch GET ${urlWithQuery}`, (span) =>
      span.setAttribute("http.url", urlWithQuery),
    );

    expect(exported.attributes["http.url"]).toBe(
      "https://[REDACTED]@api.test/users",
    );
    expect(exported.name).toBe("fetch GET https://[REDACTED]@api.test/users");
  });

  it("are replaced in every entry of an array", async () => {
    expect(
      await exportedAttribute("project.upstreams", [
        apiUrl,
        "https://api.test/users",
        databaseUrl,
      ]),
    ).toEqual([
      "https://[REDACTED]@api.test/users",
      "https://api.test/users",
      "postgresql://[REDACTED]@db.test:5432/app",
    ]);
  });

  it("are replaced in the span name", async () => {
    const { exported } = await recordSpan(`fetch GET ${apiUrl}`);

    expect(exported.name).toBe("fetch GET https://[REDACTED]@api.test/users");
  });

  it("are replaced for every URL in a status message", async () => {
    expect(
      await exportedStatusMessage(
        `no route from ${apiUrl} to ${databaseUrl} today`,
      ),
    ).toBe(
      "no route from https://[REDACTED]@api.test/users to postgresql://[REDACTED]@db.test:5432/app today",
    );
  });

  it("are replaced in the message of a recorded exception", async () => {
    const { exported } = await recordSpan("GET", (span) =>
      span.recordException(
        new TypeError(
          `Request cannot be constructed from a URL that includes credentials: ${apiUrl}`,
        ),
      ),
    );

    expect(exported.events).toHaveLength(1);
    expect(exported.events[0].attributes?.["exception.message"]).toBe(
      "Request cannot be constructed from a URL that includes credentials: https://[REDACTED]@api.test/users",
    );
    expect(JSON.stringify(exported.events)).not.toContain("hunter2");
  });

  it.each([
    ["http.url", "https://api.test:8443/users"],
    ["url.full", "https://registry.test/@scope/package"],
    ["http.target", "/@scope/package"],
    ["db.address", "postgresql://db.test:5432/app"],
    ["note", "Write to jan@acme.test about it"],
    ["note", "See https://api.test/users or write to jan@acme.test"],
  ])("%s %s has none and stays", async (key, value) => {
    expect(await exportedAttribute(key, value)).toBe(value);
  });
});

describe("messages, events and links of an exported span", () => {
  it.each([
    [
      "Failed to parse URL from /reset-password?token=abc",
      "Failed to parse URL from /reset-password",
    ],
    [
      "Failed to parse URL from reset-password?token=abc",
      "Failed to parse URL from reset-password",
    ],
    [
      "request to https://api.test/find?q=(jan)&token=abc failed after /users?search=jan 3 times",
      "request to https://api.test/find failed after /users 3 times",
    ],
  ])("status message %s → %s", async (message, expected) => {
    expect(await exportedStatusMessage(message)).toBe(expected);
  });

  it("a quoted URL in a message keeps its address and loses its token", async () => {
    const message = await exportedStatusMessage(
      'Invalid URL "https://app.test/magic-link?token=abc"',
    );

    expect(message).toContain('Invalid URL "https://app.test/magic-link');
    expect(message).not.toContain("abc");
  });

  it("a recorded exception keeps its type and the other stack lines", async () => {
    const error = new TypeError(
      "Failed to parse URL from /reset-password?token=abc",
    );
    error.stack =
      "TypeError: Failed to parse URL from /reset-password?token=abc\n    at load (/app/server.js:10:5)";

    const { exported } = await recordSpan("GET", (span) =>
      span.recordException(error),
    );

    expect(exported.events).toHaveLength(1);
    expect(exported.events[0].name).toBe("exception");
    expect(exported.events[0].attributes).toEqual({
      "exception.type": "TypeError",
      "exception.message": "Failed to parse URL from /reset-password",
      "exception.stacktrace":
        "TypeError: Failed to parse URL from /reset-password\n    at load (/app/server.js:10:5)",
    });
  });

  it("an event keeps its time and its name without the query", async () => {
    const { exported } = await recordSpan("GET", (span) =>
      span.addEvent(
        "redirect to /reset-password?token=abc",
        { "url.full": "https://app.test/a?q=jan nowak", "url.query": "q=jan" },
        [1_700_000_000, 5],
      ),
    );

    expect(exported.events).toEqual([
      {
        name: "redirect to /reset-password",
        attributes: { "url.full": "https://app.test/a" },
        time: [1_700_000_000, 5],
        droppedAttributesCount: 0,
      },
    ]);
  });

  it("a link keeps its context and loses the query of its attributes", async () => {
    const linked = {
      traceId: "11111111111111111111111111111111",
      spanId: "2222222222222222",
      traceFlags: 1,
    };
    const { exported } = await recordSpan("GET", (span) => {
      span.addLink({
        context: linked,
        attributes: { "http.target": "/users?search=jan nowak" },
      });
      span.addLink({ context: linked });
    });

    expect(exported.links).toEqual([
      { context: linked, attributes: { "http.target": "/users" } },
      { context: linked },
    ]);
  });
});

describe("what an exported span keeps", () => {
  it("method, route, status and values without a URL", async () => {
    const { exported } = await recordSpan("GET /[locale]/users", (span) =>
      span.setAttributes({
        "http.method": "GET",
        "http.target": "/users",
        "http.status_code": 200,
        "http.route": "/api/auth/[...all]",
        "next.route": "/[locale]/docs/[[...slug]]",
        "next.rsc": false,
        "gatojs.job.name": "mail.send",
        "db.query.text": "UPDATE t SET a=?,b=? WHERE c=?",
        question: "Is the user missing? Try again",
        "retry.delays": [1, 2, 3],
      }),
    );

    expect(exported.name).toBe("GET /[locale]/users");
    expect(exported.attributes).toEqual({
      "http.method": "GET",
      "http.target": "/users",
      "http.status_code": 200,
      "http.route": "/api/auth/[...all]",
      "next.route": "/[locale]/docs/[[...slug]]",
      "next.rsc": false,
      "gatojs.job.name": "mail.send",
      "db.query.text": "UPDATE t SET a=?,b=? WHERE c=?",
      question: "Is the user missing? Try again",
      "retry.delays": [1, 2, 3],
    });
  });

  it("a status without a message stays without one", async () => {
    const { exported } = await recordSpan("GET", (span) =>
      span.setStatus({ code: SpanStatusCode.ERROR }),
    );

    expect(exported.status).toEqual({ code: 2 });
  });

  it("identity, parent, kind, times, counters, resource and scope", async () => {
    const memory = new InMemorySpanExporter();
    const provider = new NodeTracerProvider({
      spanLimits: {
        attributeCountLimit: 1,
        eventCountLimit: 1,
        linkCountLimit: 1,
      },
      spanProcessors: [new SimpleSpanProcessor(hidePrivateUrlParts(memory))],
    });
    const originals: Span[] = [];
    provider.getTracer("probe", "1.2.3").startActiveSpan(
      "GET /users?search=jan",
      {
        kind: SpanKind.SERVER,
        startTime: [1_700_000_000, 0],
        attributes: { "http.target": "/users?search=jan", dropped: "x" },
      },
      (span) => {
        const link = { context: span.spanContext() };
        span.addLinks([link, link]);
        span.addEvent("first").addEvent("second");
        span.end([1_700_000_002, 500]);
        originals.push(span);
      },
    );
    await provider.forceFlush();

    const [exported] = memory.getFinishedSpans();
    const original = originals[0] as unknown as ReadableSpan;
    expect(exported.name).toBe("GET /users");
    expect(exported.spanContext()).toEqual(original.spanContext());
    expect(exported.kind).toBe(SpanKind.SERVER);
    expect(exported.startTime).toEqual([1_700_000_000, 0]);
    expect(exported.endTime).toEqual([1_700_000_002, 500]);
    expect(exported.duration).toEqual([2, 500]);
    expect(exported.ended).toBe(true);
    expect(exported.droppedAttributesCount).toBe(1);
    expect(exported.droppedEventsCount).toBe(1);
    expect(exported.droppedLinksCount).toBe(1);
    expect(exported.resource).toBe(original.resource);
    expect(exported.instrumentationScope).toMatchObject({
      name: "probe",
      version: "1.2.3",
    });
  });

  it("the parent of a child span", async () => {
    const { original } = await recordSpan("GET");
    const parentSpanContext = {
      traceId: "11111111111111111111111111111111",
      spanId: "2222222222222222",
      traceFlags: 1,
    };
    const child = Object.create(original, {
      parentSpanContext: { value: parentSpanContext, enumerable: true },
    }) as ReadableSpan;
    const received: ReadableSpan[] = [];

    hidePrivateUrlParts({
      export: (spans) => void received.push(...spans),
      shutdown: async () => undefined,
    }).export([child], () => undefined);

    expect(received.map((span) => span.parentSpanContext)).toEqual([
      parentSpanContext,
    ]);
  });
});

describe("the original span", () => {
  it("still has every value for the other processors", async () => {
    const { exported, original } = await recordSpan(
      "GET /reset-password?token=abc",
      (span) => {
        span.setAttributes({
          "http.target": "/reset-password?token=abc",
          "url.query": "token=abc",
          "http.request.header.referer": ["/a?token=abc"],
        });
        span.addEvent("sent /a?token=abc", { "http.url": "/a?token=abc" });
        span.addLink({
          context: span.spanContext(),
          attributes: { "http.url": "/a?token=abc" },
        });
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: "no /a?token=abc",
        });
      },
    );

    expect(exported.attributes["http.target"]).toBe("/reset-password");
    expect(original.name).toBe("GET /reset-password?token=abc");
    expect(original.attributes).toEqual({
      "http.target": "/reset-password?token=abc",
      "url.query": "token=abc",
      "http.request.header.referer": ["/a?token=abc"],
    });
    expect(original.events[0].name).toBe("sent /a?token=abc");
    expect(original.events[0].attributes).toEqual({
      "http.url": "/a?token=abc",
    });
    expect(original.links[0].attributes).toEqual({
      "http.url": "/a?token=abc",
    });
    expect(original.status).toEqual({ code: 2, message: "no /a?token=abc" });
  });
});

describe("the wrapped exporter", () => {
  function exporterWithResult(result: ExportResult) {
    const batches: string[][] = [];
    const exporter: SpanExporter = {
      export(spans, resultCallback) {
        batches.push(spans.map((span) => span.name));
        resultCallback(result);
      },
      shutdown: async () => undefined,
    };
    return { batches, exporter };
  }

  it("gets the whole batch once, in order, and its failure reaches the caller", async () => {
    const first = (await recordSpan("GET /a?token=abc")).original;
    const second = (await recordSpan("job mail.send")).original;
    const third = (await recordSpan("GET /c?token=abc")).original;
    const failure = {
      code: ExportResultCode.FAILED,
      error: new Error("collector is down"),
    };
    const { batches, exporter } = exporterWithResult(failure);
    const results: ExportResult[] = [];

    hidePrivateUrlParts(exporter).export([first, second, third], (result) =>
      results.push(result),
    );

    expect(batches).toEqual([["GET /a", "job mail.send", "GET /c"]]);
    expect(results).toEqual([failure]);
  });

  it("is flushed and shut down with its own state", async () => {
    class StatefulExporter implements SpanExporter {
      calls: string[] = [];
      export() {
        this.calls.push("export");
      }
      async forceFlush() {
        this.calls.push("forceFlush");
      }
      async shutdown() {
        this.calls.push("shutdown");
      }
    }
    const inner = new StatefulExporter();
    const exporter = hidePrivateUrlParts(inner);

    exporter.export([], () => undefined);
    await exporter.forceFlush?.();
    await exporter.shutdown();

    expect(inner.calls).toEqual(["export", "forceFlush", "shutdown"]);
  });

  it("a failing flush or shutdown is not hidden", async () => {
    const exporter = hidePrivateUrlParts({
      export: () => undefined,
      forceFlush: vi.fn().mockRejectedValue(new Error("flush failed")),
      shutdown: vi.fn().mockRejectedValue(new Error("shutdown failed")),
    });

    await expect(exporter.forceFlush?.()).rejects.toThrow("flush failed");
    await expect(exporter.shutdown()).rejects.toThrow("shutdown failed");
  });

  it("may have no forceFlush", async () => {
    const { exporter } = exporterWithResult({ code: ExportResultCode.SUCCESS });

    await expect(
      Promise.resolve(hidePrivateUrlParts(exporter).forceFlush?.()),
    ).resolves.toBeUndefined();
  });
});
