import { project } from "@/shared/config/project";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { verifyEnvOnStartup, processStartupIo, resolveTargetEnv } =
    await import("@gatojs/env");
  const { moduleEnvSchemas, logSinks, gatoConfig } =
    await import("@/server-registry.generated");
  verifyEnvOnStartup(process.env, processStartupIo, moduleEnvSchemas);
  const { installLogging } = await import("@/shared/lib/logging-setup");
  installLogging({ sinks: logSinks, config: gatoConfig });

  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

  const devtools =
    process.env.NODE_ENV === "development"
      ? await (
          await import("@/features/devtools/services/telemetry")
        ).installDevtoolsTelemetry()
      : { spanProcessors: [], logProcessors: [] };

  const hasDevtools = devtools.spanProcessors.length > 0;

  if (!endpoint && !hasDevtools) {
    return;
  }

  const { LoggerProvider, BatchLogRecordProcessor } =
    await import("@opentelemetry/sdk-logs");
  const { resourceFromAttributes } = await import("@opentelemetry/resources");
  const { logs } = await import("@opentelemetry/api-logs");
  const { NodeTracerProvider, BatchSpanProcessor } =
    await import("@opentelemetry/sdk-trace-node");

  const logProcessors = [...devtools.logProcessors];
  const spanProcessors = [...devtools.spanProcessors];

  if (endpoint) {
    const normalizedEndpoint = endpoint.replace(/\/$/, "");
    const { OTLPLogExporter } =
      await import("@opentelemetry/exporter-logs-otlp-http");
    const { OTLPTraceExporter } =
      await import("@opentelemetry/exporter-trace-otlp-http");
    logProcessors.unshift(
      new BatchLogRecordProcessor(
        new OTLPLogExporter({ url: `${normalizedEndpoint}/v1/logs` }),
      ),
    );
    spanProcessors.unshift(
      new BatchSpanProcessor(
        new OTLPTraceExporter({ url: `${normalizedEndpoint}/v1/traces` }),
      ),
    );
  }

  const resource = resourceFromAttributes({
    "service.name": process.env.OTEL_SERVICE_NAME?.trim() || project.slug,
    "service.version": process.env.GIT_COMMIT_SHA ?? "dev",
    "deployment.environment.name": resolveTargetEnv(process.env),
  });

  logs.setGlobalLoggerProvider(
    new LoggerProvider({ resource, processors: logProcessors }),
  );

  new NodeTracerProvider({ resource, spanProcessors }).register();
}
