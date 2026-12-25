import "./pool-env";
import { checkEnv, envWarnings, formatEnvReport } from "@gatojs/env";
import { flushLogSinks } from "@gatojs/observability";
import { Queue, type JobsOptions } from "bullmq";
import { Client } from "pg";
import {
  gatoConfig,
  logSinks,
  mailTransportDescriptors,
  modules,
  moduleEnvSchemas,
  moduleJobs,
  moduleSchedules,
  moduleSubscribers,
} from "@/server-registry.generated";
import { env } from "@/env";
import { project } from "@/shared/config/project";
import { declaredEventScope } from "@/shared/lib/events/emit-event";
import {
  createJobRegistry,
  enqueueJob,
  type EffectiveSchedule,
  type JobRegistry,
  type RegisteredJob,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import {
  installLogging,
  LOG_SINK_FLUSH_TIMEOUT_MS,
} from "@/shared/lib/logging-setup";
import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";
import { outboundPolicy, outboundStartupWarning } from "@/shared/lib/outbound";
import { prisma } from "@/shared/lib/prisma";
import { readJobsEnv } from "../env";
import { createOutboxRelay, type QueueAdder } from "../outbox/relay";
import { listenForOutbox } from "../outbox/listen";
import {
  consumerConnection,
  producerConnection,
  redisClient,
} from "../runtime/connection";
import {
  createJobProcessor,
  createJobWorkers,
  findOrganization,
  type JobWorker,
} from "../runtime/consumer";
import {
  createFailedReporter,
  FAILED_REPORT_SHUTDOWN_WAIT_MS,
  startFailedSweep,
} from "../runtime/failed-report";
import { queueNameFor } from "../runtime/queue-names";
import { checkEvictionPolicy } from "../runtime/redis-health";
import { closeClient } from "../runtime/worker-client";
import { startHeartbeat, type Heartbeat } from "./heartbeat";
import { dashboardOptionsFrom } from "./dashboard/options";
import { startWorkerHttp, type WorkerHttpServer } from "./http";
import { createShutdown, installShutdownHandlers } from "./shutdown";
import {
  checkWorker,
  startWorker,
  type CheckWorkerDeps,
  type StartWorkerDeps,
} from "./start";
import { describeStartupError } from "./startup-error";
import { startTelemetry, type WorkerTelemetry } from "./telemetry";

interface LoadedRegistry {
  registry: JobRegistry;
  jobs: RegisteredJob[];
  schedules: readonly EffectiveSchedule[];
}

function loadRegistry(): LoadedRegistry {
  const jobEntries = enabledModuleEntries(moduleJobs, gatoConfig);
  const scheduleEntries = enabledModuleEntries(moduleSchedules, gatoConfig);
  const registry = createJobRegistry({
    jobs: jobEntries,
    schedules: scheduleEntries,
    subscribers: moduleSubscribers,
    eventScope: declaredEventScope,
    config: gatoConfig,
    defaultConcurrency: readJobsEnv().JOBS_CONCURRENCY,
  });
  const enabledModules = enabledModuleEntries(
    modules.map((moduleDef) => ({ module: moduleDef.key, value: null })),
    gatoConfig,
  ).map((entry) => entry.module);
  return {
    registry,
    schedules: registry.effectiveSchedules(enabledModules),
    jobs: jobEntries.flatMap((entry) =>
      Object.entries(entry.value).map(([name, definition]) => ({
        name,
        module: entry.module,
        definition,
      })),
    ),
  };
}

function verifyEnv(): void {
  const mailEnvOptions = { mailTransports: mailTransportDescriptors };
  const result = checkEnv(process.env, moduleEnvSchemas, mailEnvOptions);
  if (!result.ok) {
    throw new Error(formatEnvReport(result.issues));
  }
  for (const warning of envWarnings(result.env, mailEnvOptions)) {
    logger.warn(warning);
  }
}

function warnAboutOutboundPolicy(): void {
  const warning = outboundStartupWarning(
    outboundPolicy(gatoConfig, env.TARGET_ENV),
  );
  if (warning !== null) {
    logger.warn(warning);
  }
}

function checkDeps(): CheckWorkerDeps & { loaded(): LoadedRegistry } {
  let loaded: LoadedRegistry | undefined;
  return {
    verifyEnv,
    loadJobs: () => {
      loaded = loadRegistry();
      return loaded.jobs;
    },
    loaded: () => {
      if (loaded === undefined) {
        throw new Error("the job registry is not loaded yet");
      }
      return loaded;
    },
  };
}

function startDeps(telemetry: WorkerTelemetry): StartWorkerDeps {
  const base = checkDeps();
  const jobsEnv = readJobsEnv();
  const consumer = consumerConnection(jobsEnv);
  const producer = producerConnection(jobsEnv);
  const prefix = jobsEnv.JOBS_PREFIX;
  const reporter = createFailedReporter();
  const queues = new Map<string, Queue>();
  const clients: ReturnType<typeof redisClient>[] = [];
  let jobWorkers: JobWorker[] = [];
  let http: WorkerHttpServer | undefined;
  let heartbeat: Heartbeat | undefined;
  let relay: { close(): Promise<void> } | undefined;
  let failedSweep: { stop(): void } | undefined;
  let shuttingDown = false;

  function queueFor(job: string): Queue {
    const name = queueNameFor(job);
    const known = queues.get(name);
    if (known !== undefined) {
      return known;
    }
    const client = redisClient(producer);
    clients.push(client);
    const queue = new Queue(name, { connection: client, prefix });
    queues.set(name, queue);
    return queue;
  }

  const queueAdder: QueueAdder = {
    add: (job, envelope, options) =>
      queueFor(job).add(job, envelope, options as JobsOptions),
  };

  const shutdown = createShutdown(
    {
      markUnhealthy: () => http?.markUnhealthy(),
      stopRelay: async () => {
        failedSweep?.stop();
        await relay?.close();
      },
      get workers() {
        return jobWorkers;
      },
      waitForFailedReports: () =>
        reporter.waitForInFlight(FAILED_REPORT_SHUTDOWN_WAIT_MS),
      closeQueues: async () => {
        try {
          await heartbeat?.stop();
        } finally {
          await Promise.all([...queues.values()].map((queue) => queue.close()));
          await Promise.all(clients.map((client) => closeClient(client)));
        }
      },
      disconnectPrisma: () => prisma.$disconnect(),
      closeHttp: async () => {
        await http?.close();
      },
      flushLogSinks: () => flushLogSinks(LOG_SINK_FLUSH_TIMEOUT_MS),
      flushTelemetry: () => telemetry.flush(),
      exit: (code) => process.exit(code),
    },
    { timeoutMs: jobsEnv.JOBS_SHUTDOWN_TIMEOUT_MS, log: logger },
  );

  return {
    ...base,
    verifyEnv: () => {
      base.verifyEnv();
      warnAboutOutboundPolicy();
    },
    poolMax: jobsEnv.JOBS_DB_POOL_MAX,
    defaultConcurrency: jobsEnv.JOBS_CONCURRENCY,
    log: logger,
    checkEviction: async () => {
      const client = redisClient(consumer);
      try {
        await checkEvictionPolicy(client, logger);
      } finally {
        await closeClient(client);
      }
    },
    createWorkers: async ({ jobs, concurrency }) => {
      jobWorkers = await createJobWorkers({
        jobs,
        processor: createJobProcessor({
          registry: base.loaded().registry,
          findOrganization,
          enqueueJob,
          appTimezone: gatoConfig.timezone,
          scheduleTimezone: (scheduleId) =>
            base.loaded().schedules.find(({ id }) => id === scheduleId)
              ?.timezone,
          log: logger,
        }),
        connection: consumer,
        prefix,
        concurrency,
        reporter,
        log: logger,
      });
      return jobWorkers;
    },
    reconcileSchedules: async () => {
      const client = redisClient(consumer);
      try {
        const { reconcileSchedules } = await import("../runtime/schedules");
        await reconcileSchedules({
          connection: client,
          prefix,
          schedules: [...base.loaded().schedules],
        });
      } finally {
        await closeClient(client);
      }
    },
    startRelay: async () => {
      const { jobs } = base.loaded();
      const outbox = createOutboxRelay({ queue: queueAdder, jobs });
      relay = await listenForOutbox({
        createClient: () => new Client({ connectionString: env.DATABASE_URL }),
        onWake: () => outbox.dispatchBatch(),
      });
      failedSweep = startFailedSweep(
        reporter,
        jobs.map((job) => queueFor(job.name)),
      );
    },
    installShutdownHandlers: () =>
      installShutdownHandlers((signal) => {
        shuttingDown = true;
        return shutdown(signal);
      }),
    isShuttingDown: () => shuttingDown,
    startHttp: async () => {
      const dashboard = dashboardOptionsFrom(jobsEnv, () =>
        base.loaded().jobs.map((job) => queueFor(job.name)),
      );
      http = await startWorkerHttp({
        port: jobsEnv.JOBS_WORKER_PORT,
        dashboard,
      });
      logger.info("worker dashboard", {
        enabled: dashboard !== undefined,
        readOnly: dashboard?.readOnly ?? null,
      });
      logger.info("worker http server listening", { port: http.port });
    },
    startHeartbeat: async () => {
      const client = redisClient(producer);
      clients.push(client);
      heartbeat = await startHeartbeat({ client, prefix, log: logger });
    },
  };
}

function workerServiceName(): string {
  return `${process.env.OTEL_SERVICE_NAME?.trim() || project.slug}-worker`;
}

async function main(argv: readonly string[]): Promise<void> {
  installLogging({
    sinks: logSinks,
    config: gatoConfig,
    service: workerServiceName(),
  });
  if (argv.includes("--check")) {
    await checkWorker(checkDeps());
    logger.info("worker check passed");
    process.exit(0);
  }
  const telemetry = await startTelemetry();
  await startWorker(startDeps(telemetry));
}

main(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(`${describeStartupError(error)}\n`);
  process.exit(1);
});
