import { CronExpressionParser } from "cron-parser";
import {
  producerConnection,
  redisClient,
  throttledErrorLogger,
} from "../../runtime/connection";
import { prisma } from "@/shared/lib/prisma";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import type { EffectiveSchedule } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type {
  JobsOverview,
  JobsOverviewFailedJob,
  JobsOverviewOrganizationSchedule,
  JobsOverviewSchedule,
} from "../../contracts/jobs-admin.types";
import { readJobsEnv } from "../../env";
import {
  listFailedJobs,
  queueCounts,
  type AdminQueueOptions,
} from "../../runtime/admin-queue";
import { adminJobRegistry, type AdminJobRegistry } from "../admin-registry";
import { truncateFailedReason } from "./failed-reason";
import { readOutboxStats } from "./outbox-stats";
import { readWorkerHeartbeats, summarizeWorkers } from "./worker-presence";

const FAILED_JOBS_LIMIT = 50;
const HOUR_MS = 3_600_000;
const ORGANIZATION_TIMEZONE = "organization";

type RedisPart = Pick<JobsOverview, "redis" | "counts" | "workers"> & {
  failed: Awaited<ReturnType<typeof listFailedJobs>>;
};

function nextRun(cron: string, zone: string, now: Date): Date {
  return CronExpressionParser.parse(cron, { currentDate: now, tz: zone })
    .next()
    .toDate();
}

function zonedWallClock(instant: Date, zone: string): string {
  return instant.toLocaleString("sv-SE", { timeZone: zone });
}

function scheduleRow(
  admin: AdminJobRegistry,
  effective: ReadonlyMap<string, EffectiveSchedule>,
  now: Date,
): JobsOverviewSchedule[] {
  return admin.registry
    .schedules()
    .filter(({ definition }) => definition.timezone !== ORGANIZATION_TIMEZONE)
    .map(({ id, definition }) => {
      const active = effective.get(id);
      const cron = active?.cron ?? definition.cron;
      const timezone =
        active?.timezone ?? definition.timezone ?? admin.appTimezone;
      const upcoming =
        active === undefined ? null : nextRun(cron, timezone, now);
      return {
        id,
        job: definition.job,
        cron,
        timezone,
        enabled: active !== undefined,
        nextRunLocal:
          upcoming === null ? null : zonedWallClock(upcoming, timezone),
        nextRunUtc: upcoming?.toISOString() ?? null,
      };
    });
}

async function organizationScheduleRows(
  admin: AdminJobRegistry,
  effective: readonly EffectiveSchedule[],
  now: Date,
): Promise<JobsOverviewOrganizationSchedule[]> {
  const organizationSchedules = effective.filter(
    (schedule) => schedule.timezone === ORGANIZATION_TIMEZONE,
  );
  if (organizationSchedules.length === 0) {
    return [];
  }
  const organizations = await withoutTenantScope(
    "jobs admin organization schedules",
    () => prisma.organization.findMany({ select: { timezone: true } }),
  );
  const horizon = now.getTime() + HOUR_MS;
  return organizationSchedules.map(({ id, job, cron }) => ({
    id,
    job,
    cron,
    dueNextHourCount: organizations.filter(
      ({ timezone }) =>
        nextRun(cron, timezone ?? admin.appTimezone, now).getTime() <= horizon,
    ).length,
  }));
}

async function failedJobRows(
  failed: RedisPart["failed"],
): Promise<JobsOverviewFailedJob[]> {
  const organizationIds = [
    ...new Set(
      failed.flatMap(({ organizationId }) =>
        organizationId === null ? [] : [organizationId],
      ),
    ),
  ];
  const organizations =
    organizationIds.length === 0
      ? []
      : await withoutTenantScope(
          "jobs admin: names of organizations with failed jobs",
          () =>
            prisma.organization.findMany({
              where: { id: { in: organizationIds } },
              select: { id: true, name: true },
            }),
        );
  const names = new Map(organizations.map(({ id, name }) => [id, name]));
  return failed.map((entry) => ({
    job: entry.job,
    jobId: entry.jobId,
    organizationName:
      entry.organizationId === null
        ? null
        : (names.get(entry.organizationId) ?? null),
    attempts: entry.attemptsMade,
    failedAt:
      entry.finishedOn === null
        ? null
        : new Date(entry.finishedOn).toISOString(),
    failedReason: truncateFailedReason(entry.failedReason),
  }));
}

async function readRedisPart(
  jobNames: readonly string[],
  now: number,
): Promise<RedisPart> {
  const env = readJobsEnv();
  const options: AdminQueueOptions = {
    connection: producerConnection(env),
    prefix: env.JOBS_PREFIX,
  };
  const heartbeatClient = redisClient(options.connection);
  heartbeatClient.on(
    "error",
    throttledErrorLogger((message, attributes) =>
      logger.warn(message, attributes),
    ),
  );
  try {
    const [counts, failed, beats] = await Promise.all([
      queueCounts(options, jobNames),
      listFailedJobs(options, jobNames, FAILED_JOBS_LIMIT),
      readWorkerHeartbeats(heartbeatClient, options.prefix),
    ]);
    return {
      redis: "ok",
      counts,
      failed,
      workers: summarizeWorkers(beats, now),
    };
  } catch (error) {
    logger.warn("jobs admin: redis unreachable", { err: error });
    return {
      redis: "unreachable",
      counts: {},
      failed: [],
      workers: { live: [], noWorkerRunning: true },
    };
  } finally {
    heartbeatClient.disconnect();
  }
}

export async function getJobsOverviewQuery(): Promise<JobsOverview> {
  await requireModuleAccess("jobs");
  const admin = adminJobRegistry();
  const now = new Date();
  const effective = admin.registry.effectiveSchedules(admin.enabledModules);
  const [redisPart, outbox, organizationSchedules] = await Promise.all([
    readRedisPart(admin.jobNames, now.getTime()),
    readOutboxStats({ now, knownJobs: admin.jobNames }),
    organizationScheduleRows(admin, effective, now),
  ]);
  return {
    redis: redisPart.redis,
    counts: redisPart.counts,
    schedules: scheduleRow(
      admin,
      new Map(effective.map((schedule) => [schedule.id, schedule])),
      now,
    ),
    organizationSchedules,
    outbox,
    failedJobs: await failedJobRows(redisPart.failed),
    workers: redisPart.workers,
  };
}
