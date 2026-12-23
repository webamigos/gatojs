// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { context, propagation, trace } from "@opentelemetry/api";
import { logs } from "@opentelemetry/api-logs";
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
import { runInJobSpan } from "@/features/jobs/runtime/job-span";
import { startTelemetry } from "@/features/jobs/worker/telemetry";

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

describe("startTelemetry: trace export over OTLP", () => {
  beforeAll(async () => {
    await new Promise<void>((resolve) =>
      collector.listen(0, "127.0.0.1", resolve),
    );
  });

  afterAll(async () => {
    collector.closeAllConnections();
    await new Promise((resolve) => collector.close(resolve));
  });

  beforeEach(() => {
    received.length = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    logs.disable();
    trace.disable();
    context.disable();
    propagation.disable();
  });

  it("a failed job leaves with its name and without the query of the URL in its error", async () => {
    const telemetry = await startTelemetry({
      OTEL_EXPORTER_OTLP_ENDPOINT: collectorUrl(),
    });
    const failure = new Error(
      "request to https://api.test/users?search=job-secret failed",
    );

    await expect(
      runInJobSpan(
        trace.getTracer("jobs"),
        {
          job: "mail.send",
          jobId: "job-1",
          attempt: 2,
          organizationId: null,
          trace: null,
        },
        () => Promise.reject(failure),
      ),
    ).rejects.toBe(failure);
    await telemetry.flush();

    expect(sentSpans()).toMatchObject([
      {
        name: "job mail.send",
        status: {
          code: 2,
          message: "request to https://api.test/users failed",
        },
        attributes: [
          { key: "gatojs.job.name", value: { stringValue: "mail.send" } },
          { key: "gatojs.job.id", value: { stringValue: "job-1" } },
          { key: "gatojs.job.attempt", value: { intValue: 2 } },
        ],
      },
    ]);
    expect(sentText()).not.toContain("job-secret");
  });

  it("URL attributes written by a job handler leave without query and path token", async () => {
    const telemetry = await startTelemetry({
      OTEL_EXPORTER_OTLP_ENDPOINT: collectorUrl(),
    });
    const span = trace.getTracer("project").startSpan("send");
    span.setAttribute(
      "url.full",
      "https://app.test/api/auth/reset-password/path-secret?callbackURL=query-secret",
    );
    span.end();
    await telemetry.flush();

    expect(sentSpans()).toMatchObject([
      {
        name: "send",
        attributes: [
          {
            key: "url.full",
            value: {
              stringValue:
                "https://app.test/api/auth/reset-password/[REDACTED]",
            },
          },
        ],
      },
    ]);
    expect(sentText()).not.toContain("secret");
  });
});
