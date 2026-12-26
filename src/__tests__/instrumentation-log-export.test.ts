// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { context, propagation, trace } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
import type { LoggerProvider } from "@opentelemetry/sdk-logs";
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
import { register } from "@/instrumentation";
import { clearProjectEnv } from "@/test/project-env";

vi.mock("@/gato.config", async (importOriginal) => {
  const { withProjectModulesDisabled } = await import("@/test/project-modules");
  return withProjectModulesDisabled(await importOriginal());
});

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

beforeEach(() => {
  clearProjectEnv();
});

describe("register: log export over OTLP", () => {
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
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    logs.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("delivers an emitted log record to /v1/logs of the configured endpoint after a flush", async () => {
    stubValidEnv();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation(() => undefined as never);

    await register();
    logs.getLogger("probe").emit({
      severityNumber: SeverityNumber.INFO,
      body: "probe-log",
    });
    await (logs.getLoggerProvider() as LoggerProvider).forceFlush();

    expect(exit).not.toHaveBeenCalled();
    expect(received.map(({ method, path }) => [method, path])).toEqual([
      ["POST", "/v1/logs"],
    ]);
    expect(JSON.parse(received[0].body)).toMatchObject({
      resourceLogs: [
        {
          scopeLogs: [
            {
              scope: { name: "probe" },
              logRecords: [{ body: { stringValue: "probe-log" } }],
            },
          ],
        },
      ],
    });
  });
});
