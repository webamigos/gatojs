// @vitest-environment node
import diagnosticsChannel from "node:diagnostics_channel";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { context, propagation, trace } from "@opentelemetry/api";
import { logs, SeverityNumber } from "@opentelemetry/api-logs";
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
import { startTelemetry } from "@/features/jobs/worker/telemetry";

interface ReceivedRequest {
  method: string | undefined;
  path: string | undefined;
  body: string;
}

const received: ReceivedRequest[] = [];
const outgoingPaths: string[] = [];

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

function recordOutgoingRequest(message: unknown) {
  outgoingPaths.push((message as { request: http.ClientRequest }).request.path);
}

function emitProbeLog() {
  logs.getLogger("probe").emit({
    severityNumber: SeverityNumber.INFO,
    body: "probe-log",
  });
}

describe("startTelemetry: log export over OTLP", () => {
  beforeAll(async () => {
    diagnosticsChannel.subscribe(
      "http.client.request.start",
      recordOutgoingRequest,
    );
    await new Promise<void>((resolve) =>
      collector.listen(0, "127.0.0.1", resolve),
    );
  });

  afterAll(async () => {
    diagnosticsChannel.unsubscribe(
      "http.client.request.start",
      recordOutgoingRequest,
    );
    collector.closeAllConnections();
    await new Promise((resolve) => collector.close(resolve));
  });

  beforeEach(() => {
    received.length = 0;
    outgoingPaths.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    logs.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("an endpoint with a trailing slash → the log reaches /v1/logs with the -worker service name after a flush", async () => {
    const telemetry = await startTelemetry({
      OTEL_EXPORTER_OTLP_ENDPOINT: `${collectorUrl()}/`,
      OTEL_SERVICE_NAME: "smoke",
    });
    emitProbeLog();
    await telemetry.flush();

    expect(outgoingPaths).toEqual(["/v1/logs"]);
    expect(received.map(({ method, path }) => [method, path])).toEqual([
      ["POST", "/v1/logs"],
    ]);
    const { resourceLogs } = JSON.parse(received[0].body);
    expect(resourceLogs).toHaveLength(1);
    expect(resourceLogs[0].resource.attributes).toContainEqual({
      key: "service.name",
      value: { stringValue: "smoke-worker" },
    });
    expect(resourceLogs[0].scopeLogs).toMatchObject([
      {
        scope: { name: "probe" },
        logRecords: [{ body: { stringValue: "probe-log" } }],
      },
    ]);
  });

  it.each([
    ["missing", { OTEL_SERVICE_NAME: "smoke" }],
    ["empty", { OTEL_EXPORTER_OTLP_ENDPOINT: "", OTEL_SERVICE_NAME: "smoke" }],
  ])(
    "endpoint %s → nothing is sent, even when process.env has one",
    async (_case, source) => {
      vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collectorUrl());

      const telemetry = await startTelemetry(source);
      emitProbeLog();
      await telemetry.flush();

      expect(outgoingPaths).toEqual([]);
      expect(received).toEqual([]);
    },
  );
});
