import { resolveTargetEnv } from "@gatojs/env";
import { project } from "@/shared/config/project";

export interface WorkerTelemetry {
  flush(): Promise<void>;
}

const NO_TELEMETRY: WorkerTelemetry = { flush: async () => undefined };

export async function startTelemetry(
  source: Record<string, string | undefined> = process.env,
): Promise<WorkerTelemetry> {
  const endpoint = source.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) {
    return NO_TELEMETRY;
  }
  const baseUrl = endpoint.replace(/\/$/, "");
  const { OTLPLogExporter } =
    await import("@opentelemetry/exporter-logs-otlp-http");
  const { LoggerProvider, BatchLogRecordProcessor } =
    await import("@opentelemetry/sdk-logs");
  const { resourceFromAttributes } = await import("@opentelemetry/resources");
  const { logs } = await import("@opentelemetry/api-logs");
  const { OTLPTraceExporter } =
    await import("@opentelemetry/exporter-trace-otlp-http");
  const { NodeTracerProvider, BatchSpanProcessor } =
    await import("@opentelemetry/sdk-trace-node");
  const { hidePrivateUrlParts } =
    await import("@/shared/lib/redaction/private-url-span-exporter");

  const resource = resourceFromAttributes({
    "service.name": `${source.OTEL_SERVICE_NAME?.trim() || project.slug}-worker`,
    "service.version": source.GIT_COMMIT_SHA ?? "dev",
    "deployment.environment.name": resolveTargetEnv(source),
  });
  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ url: `${baseUrl}/v1/logs` }),
      }),
    ],
  });
  logs.setGlobalLoggerProvider(loggerProvider);
  const tracerProvider = new NodeTracerProvider({
    resource,
    spanProcessors: [
      new BatchSpanProcessor(
        hidePrivateUrlParts(
          new OTLPTraceExporter({ url: `${baseUrl}/v1/traces` }),
        ),
      ),
    ],
  });
  tracerProvider.register();

  return {
    async flush() {
      await Promise.all([loggerProvider.shutdown(), tracerProvider.shutdown()]);
    },
  };
}
