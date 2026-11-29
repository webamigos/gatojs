// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  createJobRegistry,
  type JobMap,
  type JobRuntime,
  type ScheduleMap,
} from "@/shared/lib/jobs";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import {
  jobRuntimes,
  moduleJobs,
  moduleSchedules,
} from "@/server-registry.generated";
import { jobRuntime } from "../job-runtime";
import { jobs, schedules } from "../jobs";
import jobsModule from "../module";

describe("jobs module declarations", () => {
  it("declares jobs.outbox-prune as a system job with three attempts and one global run", () => {
    expect(jobs["jobs.outbox-prune"]).toMatchObject({
      scope: "system",
      attempts: 3,
      globalConcurrency: 1,
    });
  });

  it("takes an empty payload for jobs.outbox-prune", () => {
    expect(jobs["jobs.outbox-prune"].payload.safeParse({})).toEqual({
      success: true,
      data: {},
    });
  });

  it("schedules jobs.outbox-prune daily at 04:15, enabled by default", () => {
    expect(schedules["jobs.outbox-prune-daily"]).toStrictEqual({
      job: "jobs.outbox-prune",
      cron: "15 4 * * *",
      enabledByDefault: true,
    });
  });

  it("declares only the prune job and its schedule", () => {
    expect(Object.keys(jobs)).toEqual(["jobs.outbox-prune"]);
    expect(Object.keys(schedules)).toEqual(["jobs.outbox-prune-daily"]);
  });

  it("is the module jobs without navigation or routes", () => {
    expect(jobsModule).toMatchObject({
      key: "jobs",
      nav: [],
      routePrefixes: [],
    });
  });
});

describe("jobs in the generated server registry", () => {
  const registeredJobs = moduleJobs as readonly ModuleEntry<JobMap>[];
  const registeredSchedules =
    moduleSchedules as readonly ModuleEntry<ScheduleMap>[];
  const registeredRuntimes = jobRuntimes as readonly JobRuntime[];

  it("lists the jobs module's jobs and schedules", () => {
    expect(registeredJobs.map(({ module }) => module)).toContain("jobs");
    expect(registeredSchedules.map(({ module }) => module)).toContain("jobs");
  });

  it("builds a registry that knows jobs.outbox-prune and its schedule", () => {
    const registry = createJobRegistry({
      jobs: registeredJobs,
      schedules: registeredSchedules,
    });

    expect(registry.job("jobs.outbox-prune")).toMatchObject({
      name: "jobs.outbox-prune",
      module: "jobs",
    });
    expect(
      registry
        .effectiveSchedules(["jobs"])
        .find(({ id }) => id === "jobs.outbox-prune-daily"),
    ).toMatchObject({
      job: "jobs.outbox-prune",
      scope: "system",
      cron: "15 4 * * *",
    });
  });

  it("registers the outbox job runtime", () => {
    expect(registeredRuntimes).toContain(jobRuntime);
  });
});
