// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  context,
  propagation,
  SpanStatusCode,
  trace,
  type ProxyTracerProvider,
} from "@opentelemetry/api";
import { logs } from "@opentelemetry/api-logs";
import type { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  ensureSinkInstalled,
  getCollector,
} from "@/features/devtools/services/instance";
import { register } from "@/instrumentation";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import { clearProjectEnv } from "@/test/project-env";

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");

interface ReceivedRequest {
  method: string | undefined;
  path: string | undefined;
  body: string;
}

const received: ReceivedRequest[] = [];

const collector = http.createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    received.push({
      method: request.method,
      path: request.url,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end("{}");
  });
});

function collectorUrl(): string {
  return `http://127.0.0.1:${(collector.address() as AddressInfo).port}`;
}

function stubValidEnv() {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", undefined);
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("TARGET_ENV", "test");
  vi.stubEnv(
    "DATABASE_URL",
    "postgresql://postgres:postgres@localhost:5432/wa",
  );
  vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("EMAIL_FROM", "Gato Project <noreply@example.com>");
  vi.stubEnv("AUTH_PUBLIC_SIGNUP", "");
  vi.stubEnv("MULTI_ORG", "");
  vi.stubEnv("ADMIN_IMPERSONATION", "");
  vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", undefined);
  vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("REDIS_PASSWORD", undefined);
}

async function flushTraces() {
  const provider = trace.getTracerProvider() as ProxyTracerProvider;
  await (provider.getDelegate() as NodeTracerProvider).forceFlush();
}

function sentSpans() {
  return received
    .filter(({ path }) => path === "/v1/traces")
    .flatMap(({ body }) => JSON.parse(body).resourceSpans)
    .flatMap(({ scopeSpans }) => scopeSpans)
    .flatMap(({ spans }) => spans);
}

function sentText(): string {
  return received.map(({ body }) => body).join("\n");
}

function emitResetRequest() {
  const span = trace.getTracer("next.js").startSpan("GET", {
    attributes: {
      "http.method": "GET",
      "http.target": "/reset-password?token=start-secret",
    },
  });
  span.setAttribute("http.target", "/reset-password?token=late-secret");
  span.setAttributes({
    "http.status_code": 200,
    "next.route": "/[locale]/reset-password",
  });
  span.updateName("GET /[locale]/reset-password");
  span.end();
}

beforeEach(() => {
  clearProjectEnv();
});

describe("register: trace export over OTLP", () => {
  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      collector.listen(0, "127.0.0.1", resolve),
    );
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  afterAll(async () => {
    collector.closeAllConnections();
    await new Promise((resolve) => collector.close(resolve));
  });

  beforeEach(() => {
    received.length = 0;
    vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    removeDevtoolsSink();
    delete (globalThis as Record<symbol, unknown>)[COLLECTOR_KEY];
    logs.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("a request span leaves with its path, method, route and status, without the token", async () => {
    stubValidEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());

    await register();
    emitResetRequest();
    await flushTraces();

    const spans = sentSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].name).toBe("GET /[locale]/reset-password");
    expect(spans[0].attributes).toEqual([
      { key: "http.method", value: { stringValue: "GET" } },
      { key: "http.target", value: { stringValue: "/reset-password" } },
      { key: "http.status_code", value: { intValue: 200 } },
      {
        key: "next.route",
        value: { stringValue: "/[locale]/reset-password" },
      },
    ]);
    expect(sentText()).not.toContain("secret");
  });

  it("the password reset link of the mail leaves without its token in the path", async () => {
    stubValidEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());

    await register();
    trace
      .getTracer("next.js")
      .startSpan("GET /api/auth/[...all]", {
        attributes: {
          "http.target":
            "/api/auth/reset-password/path-secret?callbackURL=%2Freset-password",
        },
      })
      .end();
    await flushTraces();

    expect(sentSpans()).toMatchObject([
      {
        name: "GET /api/auth/[...all]",
        attributes: [
          {
            key: "http.target",
            value: { stringValue: "/api/auth/reset-password/[REDACTED]" },
          },
        ],
      },
    ]);
    expect(sentText()).not.toContain("path-secret");
  });

  it("a failed outgoing fetch leaves without the query in its name, status and exception", async () => {
    stubValidEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());
    const url = "https://api.test/users?search=fetch-secret";

    await register();
    const span = trace.getTracer("next.js").startSpan(`fetch GET ${url}`, {
      attributes: { "http.url": url, "next.span_name": `fetch GET ${url}` },
    });
    span.recordException(new TypeError(`Failed to parse URL from ${url}`));
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: `Failed to parse URL from ${url}`,
    });
    span.end();
    await flushTraces();

    expect(sentSpans()).toMatchObject([
      {
        name: "fetch GET https://api.test/users",
        status: {
          code: 2,
          message: "Failed to parse URL from https://api.test/users",
        },
      },
    ]);
    expect(sentText()).not.toContain("fetch-secret");
  });

  it("in development the dev console still gets the request next to the clean export", async () => {
    stubValidEnv();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TARGET_ENV", "local");
    vi.stubEnv("GATO_DEVTOOLS", undefined);
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());
    const consoleCollector = getCollector();
    const sessionId = consoleCollector.openSession();
    ensureSinkInstalled();

    await register();
    emitResetRequest();
    await flushTraces();
    await consoleCollector.settled();

    expect(
      consoleCollector
        .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
        .entries.filter((entry) => entry.kind === "request")
        .map((entry) => entry.data),
    ).toEqual([
      {
        method: "GET",
        path: "/reset-password",
        route: "/[locale]/reset-password",
        status: 200,
        type: "route-handler",
        actionId: null,
      },
    ]);
    expect(sentSpans()).toHaveLength(1);
    expect(sentText()).not.toContain("secret");
  });
});
