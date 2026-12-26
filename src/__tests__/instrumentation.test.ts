// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import {
  context,
  propagation,
  trace,
  type ProxyTracerProvider,
} from "@opentelemetry/api";
import { logs } from "@opentelemetry/api-logs";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import type { ReadableSpan } from "@opentelemetry/sdk-trace-base";
import { createLogger } from "@gatojs/observability";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { register } from "@/instrumentation";
import { project } from "@/shared/config/project";
import { removeDevtoolsSink } from "@/shared/lib/devtools/probe";
import {
  ensureSinkInstalled,
  getCollector,
} from "@/features/devtools/services/instance";
import { clearProjectEnv } from "@/test/project-env";

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  const { default: config } = withProjectModulesDisabled(
    await importOriginal(),
  );
  return { default: { ...config, auth: undefined } };
});

vi.mock("next/headers", () => ({
  headers: () => {
    throw new Error("headers was called outside a request scope");
  },
}));

const exporterConfigs = vi.hoisted(() => ({
  logs: [] as unknown[],
  traces: [] as unknown[],
  exportedSpanNames: [] as string[],
}));

vi.mock("@opentelemetry/exporter-logs-otlp-http", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@opentelemetry/exporter-logs-otlp-http")
    >();
  class RecordingLogExporter extends actual.OTLPLogExporter {
    constructor(...args: ConstructorParameters<typeof actual.OTLPLogExporter>) {
      super(...args);
      exporterConfigs.logs.push(args[0]);
    }

    override export(
      _items: unknown,
      resultCallback: (result: ExportResult) => void,
    ): void {
      resultCallback({ code: ExportResultCode.SUCCESS });
    }
  }
  return { ...actual, OTLPLogExporter: RecordingLogExporter };
});

vi.mock("@opentelemetry/exporter-trace-otlp-http", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@opentelemetry/exporter-trace-otlp-http")
    >();
  class RecordingTraceExporter extends actual.OTLPTraceExporter {
    constructor(
      ...args: ConstructorParameters<typeof actual.OTLPTraceExporter>
    ) {
      super(...args);
      exporterConfigs.traces.push(args[0]);
    }

    override export(
      items: unknown,
      resultCallback: (result: ExportResult) => void,
    ): void {
      for (const span of items as ReadableSpan[]) {
        exporterConfigs.exportedSpanNames.push(span.name);
      }
      resultCallback({ code: ExportResultCode.SUCCESS });
    }
  }
  return { ...actual, OTLPTraceExporter: RecordingTraceExporter };
});

function isModuleInstalled(name: string): boolean {
  const state = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), ".gato/state.json"), "utf8"),
  ) as {
    modules: Record<string, unknown>;
  };
  return name in state.modules;
}

const processExitCalled = new Error("process.exit");

function spyOnStartupOutput() {
  return {
    exit: vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined as never),
    error: vi.spyOn(console, "error").mockImplementation(() => {}),
  };
}

function isSpanRecording(): boolean {
  const span = trace.getTracer("x").startSpan("probe");
  const recording = span.isRecording();
  span.end();
  return recording;
}

beforeEach(() => {
  clearProjectEnv();
});

describe("register: walidacja env przy starcie", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  beforeEach(() => {
    exporterConfigs.logs.length = 0;
    exporterConfigs.traces.length = 0;
    exporterConfigs.exportedSpanNames.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    logs.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("runtime nodejs z błędnym env i bez OTel → raport na console.error i process.exit(1)", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).toHaveBeenCalledWith(1);
    expect(output.error).toHaveBeenCalledWith(
      expect.stringContaining("- DATABASE_URL: "),
    );
  });

  it("runtime nodejs z błędnym env i z OTel → raport i process.exit(1), zanim skonfiguruje eksport logów", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    const output = spyOnStartupOutput();
    output.exit.mockImplementation(() => {
      throw processExitCalled;
    });
    const loggerProviderBefore = logs.getLoggerProvider();

    await expect(register()).rejects.toBe(processExitCalled);

    expect(output.exit).toHaveBeenCalledWith(1);
    expect(output.error).toHaveBeenCalledWith(
      expect.stringContaining("- DATABASE_URL: "),
    );
    expect(logs.getLoggerProvider()).toBe(loggerProviderBefore);
    expect(exporterConfigs.logs).toEqual([]);
    expect(exporterConfigs.traces).toEqual([]);
    expect(isSpanRecording()).toBe(false);
  });

  it("runtime nodejs przy NODE_ENV=production → sprawdza env i kończy proces kodem 1", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).toHaveBeenCalledWith(1);
    expect(output.error).toHaveBeenCalledWith(
      expect.stringContaining("- DATABASE_URL: "),
    );
  });

  function stubValidCoreEnv() {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", undefined);
    vi.stubEnv("NODE_ENV", "test");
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
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
    vi.stubEnv("STORAGE_PROVIDER", "local");
    vi.stubEnv("STORAGE_LOCAL_PATH", undefined);
    vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
    vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("REDIS_PASSWORD", undefined);
  }

  it.skipIf(!isModuleInstalled("jobs"))(
    "nodejs runtime with a valid core env but no REDIS_URL → a single REDIS_URL issue and process.exit(1)",
    async () => {
      stubValidCoreEnv();
      vi.stubEnv("REDIS_URL", undefined);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(output.error).toHaveBeenCalledTimes(1);
      expect(output.error.mock.calls[0][0]).toMatch(
        /^Invalid environment variables \(1\):\n- REDIS_URL: REDIS_URL is required when the jobs module is enabled/,
      );
    },
  );

  it.skipIf(!isModuleInstalled("uploads"))(
    "nodejs runtime with a valid core env but STORAGE_PROVIDER=s3 and no S3_* variables → module issues in the report and process.exit(1)",
    async () => {
      stubValidCoreEnv();
      vi.stubEnv("STORAGE_PROVIDER", "s3");
      vi.stubEnv("S3_ENDPOINT", undefined);
      vi.stubEnv("S3_ACCESS_KEY_ID", undefined);
      vi.stubEnv("S3_SECRET_ACCESS_KEY", undefined);
      vi.stubEnv("S3_BUCKET", undefined);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(output.error).toHaveBeenCalledTimes(1);
      const [report] = output.error.mock.calls[0];
      expect(report).toMatch(/^Invalid environment variables \(4\):\n/);
      expect(report).toContain("\n- S3_ENDPOINT: ");
      expect(report).toContain("\n- S3_ACCESS_KEY_ID: ");
      expect(report).toContain("\n- S3_SECRET_ACCESS_KEY: ");
      expect(report).toContain("\n- S3_BUCKET: ");
    },
  );

  it.skipIf(!isModuleInstalled("api-keys"))(
    "nodejs runtime with a valid core env but no API_KEY_PEPPER → a single API_KEY_PEPPER issue and process.exit(1)",
    async () => {
      stubValidCoreEnv();
      vi.stubEnv("API_KEY_PEPPER", undefined);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(output.error).toHaveBeenCalledTimes(1);
      expect(output.error.mock.calls[0][0]).toMatch(
        /^Invalid environment variables \(1\):\n- API_KEY_PEPPER: /,
      );
    },
  );

  it.skipIf(!isModuleInstalled("encryption"))(
    "nodejs runtime with a valid core env but no ENCRYPTION_MASTER_KEY → a single ENCRYPTION_MASTER_KEY issue and process.exit(1)",
    async () => {
      stubValidCoreEnv();
      vi.stubEnv("ENCRYPTION_MASTER_KEY", undefined);
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(output.error).toHaveBeenCalledTimes(1);
      expect(output.error.mock.calls[0][0]).toMatch(
        /^Invalid environment variables \(1\):\n- ENCRYPTION_MASTER_KEY: /,
      );
    },
  );

  it.skipIf(!isModuleInstalled("encryption"))(
    "nodejs runtime with an ENCRYPTION_MASTER_KEY of the wrong length → the report names ENCRYPTION_MASTER_KEY and process.exit(1)",
    async () => {
      stubValidCoreEnv();
      vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(16));
      const output = spyOnStartupOutput();

      await register();

      expect(output.exit.mock.calls).toEqual([[1]]);
      expect(output.error.mock.calls[0][0]).toMatch(
        /^Invalid environment variables \(1\):\n- ENCRYPTION_MASTER_KEY: .*32 bytes/,
      );
    },
  );

  it("nodejs runtime with a valid core and module env → no report and no exit", async () => {
    stubValidCoreEnv();
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
  });

  it("runtime edge → bez sprawdzenia, raportu i wyjścia", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
  });

  it("faza next build w runtime nodejs → bez sprawdzenia, raportu i wyjścia", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
  });

  it("valid env without an OTLP endpoint → no log or trace exporter and no global tracer provider", async () => {
    stubValidCoreEnv();
    const output = spyOnStartupOutput();
    const loggerProviderBefore = logs.getLoggerProvider();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(exporterConfigs.logs).toEqual([]);
    expect(exporterConfigs.traces).toEqual([]);
    expect(logs.getLoggerProvider()).toBe(loggerProviderBefore);
    expect(isSpanRecording()).toBe(false);
  });

  it("valid env with the OTLP endpoint unset → no log or trace exporter", async () => {
    stubValidCoreEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", undefined);
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(exporterConfigs.logs).toEqual([]);
    expect(exporterConfigs.traces).toEqual([]);
    expect(isSpanRecording()).toBe(false);
  });

  it("OTLP endpoint with a trailing slash → one log exporter at /v1/logs and one trace exporter at /v1/traces, without a double slash", async () => {
    stubValidCoreEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318/");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(exporterConfigs.logs).toEqual([
      { url: "http://127.0.0.1:4318/v1/logs" },
    ]);
    expect(exporterConfigs.traces).toEqual([
      { url: "http://127.0.0.1:4318/v1/traces" },
    ]);
  });

  it("OTLP endpoint without a trailing slash → exporters at <endpoint>/v1/logs and <endpoint>/v1/traces", async () => {
    stubValidCoreEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector.internal:4318");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(exporterConfigs.logs).toEqual([
      { url: "http://collector.internal:4318/v1/logs" },
    ]);
    expect(exporterConfigs.traces).toEqual([
      { url: "http://collector.internal:4318/v1/traces" },
    ]);
  });

  it("OTLP endpoint set → global tracer provider registered, spans are recorded", async () => {
    stubValidCoreEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    spyOnStartupOutput();

    await register();

    expect(isSpanRecording()).toBe(true);
  });

  it("OTLP endpoint set → spans carry service.name from OTEL_SERVICE_NAME and service.version from GIT_COMMIT_SHA", async () => {
    stubValidCoreEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    vi.stubEnv("OTEL_SERVICE_NAME", "billing-api");
    vi.stubEnv("GIT_COMMIT_SHA", "abc123");
    spyOnStartupOutput();

    await register();

    const span = trace.getTracer("x").startSpan("probe");
    span.end();
    const { resource } = span as unknown as ReadableSpan;
    expect(resource.attributes["service.name"]).toBe("billing-api");
    expect(resource.attributes["service.version"]).toBe("abc123");
  });

  function stubNoMailProvider() {
    vi.stubEnv("MAIL_PROVIDER", undefined);
    vi.stubEnv("SMTP_HOST", undefined);
    vi.stubEnv("SMTP_URL", undefined);
    vi.stubEnv("RESEND_API_KEY", undefined);
  }

  function deploymentEnvironmentName(): unknown {
    const span = trace.getTracer("x").startSpan("probe");
    span.end();
    return (span as unknown as ReadableSpan).resource.attributes[
      "deployment.environment.name"
    ];
  }

  it("OTLP endpoint with TARGET_ENV=staging and NODE_ENV=production → deployment.environment.name is staging", async () => {
    stubValidCoreEnv();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
    vi.stubEnv("TARGET_ENV", "staging");
    vi.stubEnv("SMTP_URL", "smtp://127.0.0.1:1025");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    const output = spyOnStartupOutput();

    await register();

    expect(output.error.mock.calls).toEqual([]);
    expect(output.exit).not.toHaveBeenCalled();
    expect(deploymentEnvironmentName()).toBe("staging");
  });

  it("OTLP endpoint with neither TARGET_ENV nor NODE_ENV set → deployment.environment.name is local", async () => {
    stubValidCoreEnv();
    vi.stubEnv("NODE_ENV", undefined);
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(deploymentEnvironmentName()).toBe("local");
  });

  it("OTLP endpoint with TARGET_ENV=' E2E ' and NODE_ENV=production → deployment.environment.name is the resolved e2e", async () => {
    stubValidCoreEnv();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
    vi.stubEnv("TARGET_ENV", " E2E ");
    vi.stubEnv("SMTP_URL", "smtp://127.0.0.1:1025");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    const output = spyOnStartupOutput();

    await register();

    expect(output.error.mock.calls).toEqual([]);
    expect(output.exit).not.toHaveBeenCalled();
    expect(deploymentEnvironmentName()).toBe("e2e");
  });

  it("OTLP endpoint with TARGET_ENV unset and NODE_ENV=test → deployment.environment.name is test", async () => {
    stubValidCoreEnv();
    vi.stubEnv("TARGET_ENV", undefined);
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    const output = spyOnStartupOutput();

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(deploymentEnvironmentName()).toBe("test");
  });

  it("nodejs runtime in staging without a mail provider → one warning line on stderr, no exit", async () => {
    stubValidCoreEnv();
    stubNoMailProvider();
    vi.stubEnv("TARGET_ENV", "staging");
    const output = spyOnStartupOutput();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect([...warn.mock.calls, ...output.error.mock.calls]).toEqual([
      ["no mail provider configured for staging: mail is only logged"],
    ]);
  });

  it("nodejs runtime with TARGET_ENV=e2e, NODE_ENV=production and no mail provider → no warning, no report, no exit", async () => {
    stubValidCoreEnv();
    stubNoMailProvider();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
    vi.stubEnv("TARGET_ENV", "e2e");
    const output = spyOnStartupOutput();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await register();

    expect(output.exit).not.toHaveBeenCalled();
    expect(output.error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("edge runtime with an OTLP endpoint → no exporters", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318");
    spyOnStartupOutput();

    await register();

    expect(exporterConfigs.logs).toEqual([]);
    expect(exporterConfigs.traces).toEqual([]);
  });
});

const COLLECTOR_KEY = Symbol.for("gatojs.devtools.collector");
const OTLP_ENDPOINT = "http://127.0.0.1:4318";

function stubDevelopment(targetEnv: string) {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", undefined);
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("TARGET_ENV", targetEnv);
  vi.stubEnv("GATO_DEVTOOLS", undefined);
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
  vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "");
  vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_LOCAL_PATH", undefined);
  vi.stubEnv("ENCRYPTION_PROVIDER", undefined);
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "ab".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("REDIS_PASSWORD", undefined);
}

function stubProduction() {
  stubDevelopment("e2e");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("STORAGE_LOCAL_PATH", "/var/lib/app/uploads");
  vi.stubEnv("SMTP_URL", "smtp://127.0.0.1:1025");
  vi.stubEnv("GATO_DEVTOOLS", "true");
}

function openConsoleSession() {
  const collector = getCollector();
  const sessionId = collector.openSession();
  ensureSinkInstalled();
  return { collector, sessionId };
}

function entriesOfKind(
  collector: ReturnType<typeof getCollector>,
  sessionId: string,
  kind: string,
) {
  return collector
    .entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
    .entries.filter((entry) => entry.kind === kind);
}

async function flushTraceExporter() {
  const provider = trace.getTracerProvider() as ProxyTracerProvider;
  await (
    provider.getDelegate() as unknown as { forceFlush(): Promise<void> }
  ).forceFlush();
}

describe("register: resource attributes", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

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

  function resourceAttribute(key: string): unknown {
    const span = trace.getTracer("x").startSpan("probe");
    span.end();
    return (span as unknown as ReadableSpan).resource.attributes[key];
  }

  it("trims OTEL_SERVICE_NAME and takes GIT_COMMIT_SHA as the service version", async () => {
    stubDevelopment("ci");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", OTLP_ENDPOINT);
    vi.stubEnv("OTEL_SERVICE_NAME", "  my-service  ");
    vi.stubEnv("GIT_COMMIT_SHA", "abc123");
    spyOnStartupOutput();

    await register();

    expect(resourceAttribute("service.name")).toBe("my-service");
    expect(resourceAttribute("service.version")).toBe("abc123");
  });

  it("falls back to the project slug for a blank OTEL_SERVICE_NAME and to dev without GIT_COMMIT_SHA", async () => {
    stubDevelopment("ci");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", OTLP_ENDPOINT);
    vi.stubEnv("OTEL_SERVICE_NAME", "   ");
    vi.stubEnv("GIT_COMMIT_SHA", undefined);
    spyOnStartupOutput();

    await register();

    expect(resourceAttribute("service.name")).toBe(project.slug);
    expect(resourceAttribute("service.version")).toBe("dev");
  });
});

describe("register: dev console telemetry", () => {
  beforeAll(async () => {
    await import("@gatojs/env");
    await import("@/server-registry.generated");
  }, 60_000);

  beforeEach(() => {
    exporterConfigs.logs.length = 0;
    exporterConfigs.traces.length = 0;
    exporterConfigs.exportedSpanNames.length = 0;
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

  it("development, TARGET_ENV=local, no endpoint → a span reaches the collector and no OTLP exporter is constructed", async () => {
    stubDevelopment("local");
    const output = spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    trace
      .getTracer("t")
      .startSpan("GET /api/spike/log", {
        attributes: { "next.route": "/api/spike/log", "http.status_code": 200 },
      })
      .end();
    await collector.settled();

    expect(output.exit).not.toHaveBeenCalled();
    expect(exporterConfigs.traces).toEqual([]);
    expect(exporterConfigs.logs).toEqual([]);
    expect(
      entriesOfKind(collector, sessionId, "request").map((entry) => entry.data),
    ).toEqual([
      {
        method: "GET",
        path: "/api/spike/log",
        route: "/api/spike/log",
        status: 200,
        type: "route-handler",
        actionId: null,
      },
    ]);
  });

  it("development, TARGET_ENV=local, with an endpoint → the span reaches both the exporter and the collector", async () => {
    stubDevelopment("local");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", OTLP_ENDPOINT);
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    await flushTraceExporter();
    await collector.settled();

    expect(exporterConfigs.traces).toEqual([
      { url: "http://127.0.0.1:4318/v1/traces" },
    ]);
    expect(exporterConfigs.exportedSpanNames).toEqual(["GET /api/spike/log"]);
    expect(entriesOfKind(collector, sessionId, "request")).toHaveLength(1);
  });

  it("production without an endpoint, every devtools switch on → no tracer provider, no exporter, nothing collected", async () => {
    stubProduction();
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();
    const loggerProviderBefore = logs.getLoggerProvider();

    await register();
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    createLogger("t").error("x", { password: "p" });
    await collector.settled();

    expect(isSpanRecording()).toBe(false);
    expect(logs.getLoggerProvider()).toBe(loggerProviderBefore);
    expect(exporterConfigs.traces).toEqual([]);
    expect(exporterConfigs.logs).toEqual([]);
    expect(
      collector.entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
        .entries,
    ).toEqual([]);
  });

  it("production with an endpoint, every devtools switch on → the exporter gets the span and the collector does not", async () => {
    stubProduction();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", OTLP_ENDPOINT);
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    createLogger("t").error("x");
    await flushTraceExporter();
    await collector.settled();

    expect(exporterConfigs.exportedSpanNames).toEqual(["GET /api/spike/log"]);
    expect(
      collector.entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
        .entries,
    ).toEqual([]);
  });

  it("development with TARGET_ENV=ci and no endpoint → no provider, no exporter and no entries", async () => {
    stubDevelopment("ci");
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();
    const loggerProviderBefore = logs.getLoggerProvider();

    await register();
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    createLogger("t").error("x");
    await collector.settled();

    expect(isSpanRecording()).toBe(false);
    expect(logs.getLoggerProvider()).toBe(loggerProviderBefore);
    expect(exporterConfigs.traces).toEqual([]);
    expect(exporterConfigs.logs).toEqual([]);
    expect(
      collector.entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
        .entries,
    ).toEqual([]);
  });

  it("development with TARGET_ENV=ci and an endpoint → the exporter gets the span and the collector does not", async () => {
    stubDevelopment("ci");
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", OTLP_ENDPOINT);
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    await flushTraceExporter();
    await collector.settled();

    expect(exporterConfigs.exportedSpanNames).toEqual(["GET /api/spike/log"]);
    expect(entriesOfKind(collector, sessionId, "request")).toEqual([]);
  });

  it("development with GATO_DEVTOOLS=false and no endpoint → no provider and no exporter", async () => {
    stubDevelopment("local");
    vi.stubEnv("GATO_DEVTOOLS", "false");
    spyOnStartupOutput();

    await register();

    expect(isSpanRecording()).toBe(false);
    expect(exporterConfigs.traces).toEqual([]);
    expect(exporterConfigs.logs).toEqual([]);
  });

  it("logger.error with a password attribute inside an active span → a redacted log entry with the span's trace id as request id, console output unchanged", async () => {
    stubDevelopment("local");
    vi.stubEnv("LOG_LEVEL", "info");
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const traceId = trace.getTracer("t").startActiveSpan("GET /x", (span) => {
      createLogger("t").error("x", { password: "p" });
      span.end();
      return span.spanContext().traceId;
    });
    await collector.settled();

    const [entry] = entriesOfKind(collector, sessionId, "log");
    expect(entry.data).toEqual({
      level: "error",
      message: "x",
      attributes: { password: "[REDACTED]" },
    });
    expect(entry.requestId).toBe(traceId);
    expect(consoleError.mock.calls).toEqual([["[ERROR] x", { password: "p" }]]);
  });

  it("logger.error outside any span → a log entry with a null request id", async () => {
    stubDevelopment("local");
    vi.stubEnv("LOG_LEVEL", "debug");
    spyOnStartupOutput();
    const { collector, sessionId } = openConsoleSession();

    await register();
    vi.spyOn(console, "error").mockImplementation(() => {});
    createLogger("t").error("x");
    await collector.settled();

    expect(
      entriesOfKind(collector, sessionId, "log").map(
        (entry) => entry.requestId,
      ),
    ).toEqual([null]);
  });

  it("no console session → spans and logs are not recorded, also not for a session opened afterwards", async () => {
    stubDevelopment("local");
    spyOnStartupOutput();
    const collector = getCollector();
    const heard = vi.fn();
    collector.subscribe(heard);

    await register();
    vi.spyOn(console, "error").mockImplementation(() => {});
    trace.getTracer("t").startSpan("GET /api/spike/log").end();
    createLogger("t").error("x");
    await collector.settled();
    const { sessionId } = openConsoleSession();

    expect(heard).not.toHaveBeenCalled();
    expect(
      collector.entriesFor(sessionId, { since: 0, limit: 100, loopback: true })
        .entries,
    ).toEqual([]);
  });
});
