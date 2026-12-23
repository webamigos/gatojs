import { project } from "@/shared/config/project";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { verifyEnvOnStartup, processStartupIo, resolveTargetEnv } =
    await import("@gatojs/env");
  const {
    moduleEnvSchemas,
    logSinks,
    gatoConfig,
    mailTransportDescriptors,
    signupFieldDefinitions,
    authPlugins,
  } = await import("@/server-registry.generated");
  const { resolveAuthSettings } =
    await import("@/shared/lib/modules/gato-config-auth");
  const authSettings = resolveAuthSettings(gatoConfig);
  const socialProviderIds = authSettings.socialProviders.map(
    (provider) => provider.id,
  );
  verifyEnvOnStartup(process.env, processStartupIo, moduleEnvSchemas, {
    mailTransports: mailTransportDescriptors,
    socialProviderIds,
  });
  const { verifyAuthOnStartup } =
    await import("@/shared/lib/auth/auth-startup-checks");
  const { hasRequiredSignupField } =
    await import("@/shared/lib/auth/signup-field-validation");
  verifyAuthOnStartup({
    source: process.env,
    io: processStartupIo,
    moduleSchemas: moduleEnvSchemas,
    options: { mailTransports: mailTransportDescriptors, socialProviderIds },
    settings: authSettings,
    requiredSignupField: hasRequiredSignupField(signupFieldDefinitions),
    authPluginIds: (authPlugins as readonly { id: string }[]).map(
      ({ id }) => id,
    ),
  });
  const { installLogging, LOG_SINK_FLUSH_TIMEOUT_MS } =
    await import("@/shared/lib/logging-setup");
  installLogging({ sinks: logSinks, config: gatoConfig });
  const { flushLogSinks } = await import("@gatojs/observability");
  const { installShutdownFlush, SHUTDOWN_FLUSH_TIMEOUT_MS } =
    await import("@/shared/lib/shutdown-flush");
  const { flushCallLogOnShutdown, CALL_LOG_FLUSH_TIMEOUT_MS } =
    await import("@/shared/lib/call-log/shutdown");
  let flushTelemetry: () => Promise<void> = async () => undefined;
  installShutdownFlush({
    steps: [
      {
        name: "flushCallLog",
        run: () => flushCallLogOnShutdown(CALL_LOG_FLUSH_TIMEOUT_MS),
      },
      {
        name: "flushLogSinks",
        run: () => flushLogSinks(LOG_SINK_FLUSH_TIMEOUT_MS),
      },
      { name: "flushTelemetry", run: () => flushTelemetry() },
    ],
    timeoutMs: SHUTDOWN_FLUSH_TIMEOUT_MS,
  });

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
    const { hidePrivateUrlParts } =
      await import("@/shared/lib/redaction/private-url-span-exporter");
    logProcessors.unshift(
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${normalizedEndpoint}/v1/logs`,
        }),
      }),
    );
    spanProcessors.unshift(
      new BatchSpanProcessor(
        hidePrivateUrlParts(
          new OTLPTraceExporter({ url: `${normalizedEndpoint}/v1/traces` }),
        ),
      ),
    );
  }

  const resource = resourceFromAttributes({
    "service.name": process.env.OTEL_SERVICE_NAME?.trim() || project.slug,
    "service.version": process.env.GIT_COMMIT_SHA ?? "dev",
    "deployment.environment.name": resolveTargetEnv(process.env),
  });

  const loggerProvider = new LoggerProvider({
    resource,
    processors: logProcessors,
  });
  logs.setGlobalLoggerProvider(loggerProvider);

  const tracerProvider = new NodeTracerProvider({ resource, spanProcessors });
  tracerProvider.register();

  flushTelemetry = async () => {
    await Promise.all([loggerProvider.shutdown(), tracerProvider.shutdown()]);
  };
}
